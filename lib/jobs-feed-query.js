'use strict';

// The one builder of the job-feed filter query, shared by `trackly jobs` and the local trackly_search_jobs
// tool. The filters, their value domains and their wire encoding come from the vendored registry
// (contracts/feed-filters/params.json, generated in close-ai and synced by contract-sync.json), so a filter
// added there is one entry to map here and test/feed-filters-contract.test.js names it. The backend stays
// the validator and fails closed with HTTP 400; domains are checked here only so a bad value fails before
// the request.

const { params: FEED_FILTER_PARAMS } = require('../contracts/feed-filters/params.json');

// A published value that means "no filter": accepted as input, never sent.
const NO_FILTER_VALUES = Object.freeze({ sponsorship: 'all' });

// The registry's clearValue turns a saved choice off for one request. Some are values like any other (all, 0, every
// role type) and are accepted even outside the domain; a list cleared by an empty value (usStates=) is an empty list
// here and the word "all" on the command line. The MCP tools do not offer the empty form, as on the hosted server.
const isClearedList = (entry, value) => entry.multiple && entry.clearValue === '' && Array.isArray(value) && value.length === 0;

// CLI flags published before the registry keep their names; every other param is its kebab-case wire name.
const CLI_FLAG_OVERRIDES = Object.freeze({
  jobFunction: 'function',
  locationFilter: 'region',
  jobModality: 'job-type',
  search: 'keywords',
  workArrangements: 'work-arrangement',
});

const kebab = (name) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const cliFlag = (entry) => CLI_FLAG_OVERRIDES[entry.param] ?? kebab(entry.param);
// MCP arguments published before the registry keep their names (the registry's mcpArg); new ones use the wire name.
const mcpArg = (entry) => entry.mcpArg ?? entry.param;
// The value list of an enum or integer-list registry entry.
function registryValues(param) {
  const entry = FEED_FILTER_PARAMS.find((e) => e.param === param);
  if (!entry || !Array.isArray(entry.values.values)) throw new Error(`jobs-feed-query: registry param ${param} has no value list`);
  return [...entry.values.values];
}

const isBool = (entry) => entry.values.kind === 'bool';

const FIELD_PREFIX = /^(title|company|desc):/i;

// Splits on whitespace outside quotes; "(" and ")" outside quotes are tokens of their own (TracklyWeb search-operators.ts).
function tokenize(text) {
  const tokens = [];
  let current = '';
  let inQuote = false;
  const flush = () => { if (current) tokens.push(current); current = ''; };
  for (const char of text) {
    if (char === '"') { inQuote = !inQuote; current += char; }
    else if (inQuote) current += char;
    else if (/\s/.test(char)) flush();
    else if (char === '(' || char === ')') {
      if (char === '(' && current === '-') { tokens.push('-('); current = ''; } else { flush(); tokens.push(char); }
    } else current += char;
  }
  flush();
  return tokens;
}

const isOpen = (t) => t === '(' || t === '-(';
const isGrammarToken = (t) => t === 'OR' || isOpen(t) || t.startsWith(')')
  || (t.startsWith('-') && t.length > 1) || t.includes('"') || FIELD_PREFIX.test(t);

// A lowercase `or` between two terms means either of the two. At the top level a chain `a or b (or c)` of simple terms
// becomes one bracketed group, so every other word keeps its own routing; next to a bracket or inside one it is the
// plain OR operator. A leading, trailing or doubled `or` stays a word.
function normalizeLowercaseOr(tokens) {
  const isWordOr = (t) => t !== undefined && t !== 'OR' && t.toLowerCase() === 'or';
  const operand = (t) => t !== undefined && t !== 'OR' && !isWordOr(t);
  const simple = (t) => operand(t) && !isOpen(t) && !t.startsWith(')');
  const out = [];
  let depth = 0;
  for (let i = 0; i < tokens.length;) {
    const t = tokens[i];
    if (depth === 0 && simple(t) && isWordOr(tokens[i + 1]) && simple(tokens[i + 2])) {
      const group = [t];
      let j = i + 1;
      while (isWordOr(tokens[j]) && simple(tokens[j + 1])) {
        group.push('OR', tokens[j + 1]);
        j += 2;
      }
      out.push('(', ...group, ')');
      i = j;
      continue;
    }
    const before = tokens[i - 1];
    const after = tokens[i + 1];
    out.push(isWordOr(t) && operand(before) && !isOpen(before) && operand(after) && !after.startsWith(')') ? 'OR' : t);
    if (isOpen(t)) depth += 1;
    else if (t.startsWith(')')) depth = Math.max(0, depth - 1);
    i += 1;
  }
  return out;
}

// Joins tokens without padding brackets: `(a OR b)`, not `( a OR b )`.
const joinTokens = (tokens) => tokens.reduce((text, token, i) => (i === 0 ? token
  : text + (isOpen(tokens[i - 1]) || token.startsWith(')') ? '' : ' ') + token), '');

// Where search-box text travels, by the same rule as TracklyWeb's and the hosted MCP's routeSearchText. Plain top-level
// words go to the ranked `search`; operator terms (a leading minus, quotes, brackets, field prefixes) go to the keyword
// grammar `q`, and the feed ANDs the two. Text with a top-level OR or unbalanced brackets cannot be split and goes
// whole to `q`, as does any text searched in the description.
function routeSearchText(text, searchInDescription = false) {
  const trimmed = text.trim();
  if (!trimmed) return {};
  const raw = tokenize(trimmed);
  const tokens = normalizeLowercaseOr(raw);
  const changed = tokens.length !== raw.length || tokens.some((t, i) => t !== raw[i]);
  const whole = changed ? joinTokens(tokens) : trimmed;
  if (searchInDescription) return { q: whole };
  if (!tokens.some(isGrammarToken)) return { search: trimmed };
  const plain = [];
  const keyword = [];
  let depth = 0;
  for (const t of tokens) {
    if (depth === 0 && (t === 'OR' || t.startsWith(')'))) return { q: whole };
    const grouped = depth > 0 || isOpen(t);
    if (isOpen(t)) depth += 1;
    else if (t.startsWith(')')) depth -= 1;
    (grouped || isGrammarToken(t) ? keyword : plain).push(t);
  }
  if (plain.length === 0 || depth !== 0) return { q: whole };
  return { search: plain.join(' '), q: joinTokens(keyword) };
}

// The registry's `normalize: "skill"` rule: trim, collapse whitespace runs, lowercase.
const normalizeItem = (domain, value) => (domain.normalize === 'skill'
  ? String(value).trim().replace(/\s+/g, ' ').toLowerCase()
  : String(value).trim());

// A list's items: trimmed, normalised, blanks and repeats dropped, as the server does.
const listItems = (entry, value) => [...new Set((Array.isArray(value) ? value : [value])
  .map((v) => normalizeItem(entry.values, v)).filter((v) => v !== ''))];

// Why `value` is outside the entry's domain, or null.
function domainError(entry, value) {
  const d = entry.values;
  if (entry.clearValue && String(value) === entry.clearValue) return null;
  switch (d.kind) {
    case 'enum':
    case 'intList': return d.values.includes(value) ? null : `Use: ${d.values.join(', ')}.`;
    case 'int': return Number.isInteger(value) && value >= d.min && value <= d.max ? null : `Use a whole number from ${d.min} to ${d.max}.`;
    case 'bool': return typeof value === 'boolean' ? null : 'Use it as a flag with no value.';
    case 'string': {
      const text = normalizeItem(d, value);
      if (text === '') return 'Use a non-empty value.';
      if (d.maxLength !== undefined && text.length > d.maxLength) return `Use at most ${d.maxLength} characters.`;
      if (d.pattern !== undefined && !new RegExp(d.pattern, d.patternFlags).test(text)) return 'It has a character the filter does not accept.';
      return null;
    }
    default: throw new Error(`jobs-feed-query: unknown value kind ${d.kind}`);
  }
}

// Throws on a value outside the registry domain. `name` is how the caller knows the filter (a flag or an argument).
function assertFeedFilterValue(entry, value, name = entry.param) {
  if (value === undefined || value === null || value === NO_FILTER_VALUES[entry.param]) return;
  if (!entry.multiple) {
    const why = domainError(entry, value);
    if (why) throw new Error(`Invalid ${name} value "${value}". ${why}`);
    return;
  }
  if (isClearedList(entry, value)) return;
  const items = listItems(entry, value);
  if (items.length === 0) throw new Error(`${name} needs at least one value.`);
  if (entry.maxItems !== undefined && items.length > entry.maxItems) throw new Error(`${name} takes at most ${entry.maxItems} distinct values.`);
  for (const item of items) {
    const why = domainError(entry, item);
    if (why) throw new Error(`Invalid ${name} value "${item}". ${why}`);
  }
}

// The wire value of one selection entry, or null when it sends nothing (absent, false, blank, or the server default).
// The one empty value that is sent is the clearValue of a cleared list.
function wireValue(entry, raw) {
  if (raw === undefined || raw === null) return null;
  if (isClearedList(entry, raw)) return entry.clearValue;
  if (isBool(entry)) return raw === true ? entry.values.trueValue : null;
  const text = entry.multiple ? listItems(entry, raw).join(',') : String(raw).trim();
  return text === '' || text === entry.wireDefault || text === NO_FILTER_VALUES[entry.param] ? null : text;
}

/**
 * The location combinations the backend reads differently from what a caller means, shared by `trackly jobs` and
 * the local MCP tool so neither accepts them. `remote` is the remote-only shorthand (usStates=REMOTE); `hasParent`
 * is a region or locationFilter. Throws on: remote with a state or province list (the backend would OR them, so
 * non-remote jobs in those places come back), and a parent region with remote or with only-REMOTE children (that
 * overrides the parent).
 */
function assertRemoteLocationRules({ remote = false, hasParent = false, usStates, caProvinces }) {
  if (remote && (usStates !== undefined || caProvinces !== undefined)) {
    throw new Error('remote cannot be combined with a state or province list: use remote alone for remote-only jobs, or include REMOTE in the list for alternatives.');
  }
  const children = [...(usStates ?? []), ...(caProvinces ?? [])];
  const remoteOnlyChildren = children.length > 0 && children.every((value) => value === 'REMOTE');
  if (hasParent && (remote || remoteOnlyChildren)) {
    throw new Error('remote (or REMOTE-only states and provinces) cannot be combined with a region: it overrides the region. Use the work arrangement filter (remote) with the region for remote work within that geography.');
  }
}

/**
 * Adds the feed filters of `selection` (values keyed by the registry's wire param names) to `qs`, the way
 * TracklyWeb sends them: lists comma-joined, a false flag and a default omitted, search-box text split between
 * search and q (routeSearchText) unless q is given. Domain-checked first; throws on a bad value. Returns `qs`.
 */
function buildFeedFilterQuery(selection, qs = new URLSearchParams()) {
  const picked = { ...selection };
  if (typeof picked.search === 'string' && picked.q === undefined) {
    const routed = routeSearchText(picked.search, picked.qIn === 'all');
    if (routed.q !== undefined) {
      picked.search = routed.search;
      picked.q = routed.q;
    }
  }
  for (const entry of FEED_FILTER_PARAMS) {
    assertFeedFilterValue(entry, picked[entry.param]);
    const value = wireValue(entry, picked[entry.param]);
    if (value !== null) qs.set(entry.param, value);
  }
  return qs;
}

// The selection a `trackly jobs` command line asks for, from the parsed flags. A list flag is comma-separated and
// a boolean flag takes no value; `all` clears a list that is cleared by an empty value. Throws a message naming the flag when a value is missing or outside its domain.
function selectionFromFlags(args) {
  const selection = {};
  for (const entry of FEED_FILTER_PARAMS) {
    const flag = cliFlag(entry);
    const raw = args[flag];
    if (raw === undefined) continue;
    if (isBool(entry)) {
      if (raw !== true) throw new Error(`--${flag} takes no value.`);
      selection[entry.param] = true;
      continue;
    }
    if (typeof raw !== 'string' || !raw.trim()) throw new Error(`--${flag} requires a value.`);
    const kind = entry.values.kind;
    const one = (text) => ((kind === 'int' || kind === 'intList') && /^(0|[1-9]\d*)$/.test(text.trim()) ? Number(text) : text.trim());
    const cleared = entry.multiple && entry.clearValue === '' && raw.trim() === 'all';
    selection[entry.param] = cleared ? [] : entry.multiple ? raw.split(',').map(one) : one(raw);
    assertFeedFilterValue(entry, selection[entry.param], `--${flag}`);
  }
  return selection;
}

module.exports = {
  FEED_FILTER_PARAMS,
  NO_FILTER_VALUES,
  assertFeedFilterValue,
  assertRemoteLocationRules,
  buildFeedFilterQuery,
  cliFlag,
  mcpArg,
  registryValues,
  selectionFromFlags,
};

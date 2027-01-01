'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const PLUGIN_ROOT = path.join(__dirname, '..', 'plugins', 'trackly');
const RECORD_PATH = path.join(PLUGIN_ROOT, 'hosted-tools.json');
const SERVERS = ['hosted', 'classic', 'openai', 'claude', 'claudeApply'];

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortKeys(value[key])]));
}

function summarize(server, tools) {
  assert.ok(Array.isArray(tools), `${server}: the tool list is not an array`);
  assert.ok(tools.length, `${server}: the tool list is empty`);
  const entries = new Map();
  for (const { name, inputSchema, securitySchemes, annotations = {}, _meta = {} } of tools) {
    assert.ok(typeof name === 'string' && name, `${server}: a tool has no name`);
    assert.ok(!entries.has(name), `${server}: ${name} is listed twice`);
    assert.ok(inputSchema && typeof inputSchema === 'object', `${server}: ${name} has no input schema`);
    assert.equal(securitySchemes, undefined, `${server}: ${name} has security schemes outside _meta`);
    const schemes = _meta.securitySchemes;
    const [scheme] = Array.isArray(schemes) && schemes.length === 1 ? schemes : [];
    assert.ok((server === 'hosted' && schemes === undefined)
      || (scheme?.type === 'oauth2' && scheme.scopes?.length && Object.keys(scheme).length === 2),
    `${server}: ${name} must have exactly one oauth2 security scheme with scopes`);
    entries.set(name, {
      inputSchemaSha256: crypto.createHash('sha256').update(JSON.stringify(sortKeys(inputSchema))).digest('hex'),
      readOnlyHint: annotations.readOnlyHint ?? null,
      destructiveHint: annotations.destructiveHint ?? null,
      scopes: scheme ? [...scheme.scopes].sort() : null,
    });
  }
  return Object.fromEntries([...entries].sort(([a], [b]) => (a < b ? -1 : 1)));
}

function differences(server, before = {}, after) {
  const found = [];
  for (const name of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (!before[name]) found.push(`${server}: ${name} was added`);
    else if (!after[name]) found.push(`${server}: ${name} was removed`);
    else {
      const fields = Object.keys(after[name])
        .filter((field) => JSON.stringify(before[name][field]) !== JSON.stringify(after[name][field]));
      if (fields.length) found.push(`${server}: ${name} changed: ${fields.join(', ')}`);
    }
  }
  return found;
}

const count = (servers) => Object.fromEntries(SERVERS.map((server) => [server, Object.keys(servers[server]).length]));

function parseToolLists(text = '') {
  const pairs = text.split(',').map((pair) => pair.split('='));
  const paths = new Map(pairs.filter(([, file]) => file));
  assert.ok(pairs.length === SERVERS.length && SERVERS.every((server) => paths.has(server)),
    `TRACKLY_BACKEND_TOOL_LISTS must name one path for each of ${SERVERS.join(', ')}`);
  return paths;
}

function verifyHostedTools({ backendDir, backendSha, toolLists, recordPath = RECORD_PATH, update = false }) {
  assert.match(backendSha || '', /^[0-9a-f]{40}$/, 'TRACKLY_BACKEND_SHA must be a full 40-character commit');
  const paths = parseToolLists(toolLists);
  const git = (...args) => execFileSync('git', ['-C', backendDir, '--no-replace-objects', ...args], {
    encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    git('merge-base', '--is-ancestor', backendSha, 'refs/remotes/origin/main');
  } catch {
    throw new Error(`${backendSha} is not on origin/main of ${backendDir}`);
  }
  const servers = Object.fromEntries(SERVERS.map((server) => [
    server, summarize(server, JSON.parse(git('show', `${backendSha}:${paths.get(server)}`))),
  ]));
  const recorded = update && !fs.existsSync(recordPath) ? { notInPackage: [], servers: {} } : readJson(recordPath);
  const changes = SERVERS.flatMap((server) => differences(server, recorded.servers[server], servers[server]));
  if (update) {
    const { notInPackage } = recorded;
    fs.writeFileSync(recordPath, `${JSON.stringify({ commit: backendSha, notInPackage, servers }, null, 2)}\n`);
  } else {
    assert.ok(!changes.length, `The hosted tools differ from ${recordPath}:\n${changes.join('\n')}`);
  }
  return { counts: count(servers), changes };
}

function checkRecord({ recordPath = RECORD_PATH } = {}) {
  const { notInPackage, servers } = readJson(recordPath);
  const lock = readJson(path.join(PLUGIN_ROOT, 'skill-lock.json'));
  const openai = readJson(path.join(PLUGIN_ROOT, 'listing', 'openai', 'tools.json')).tools;
  const claude = readJson(path.join(PLUGIN_ROOT, 'listing', 'claude', 'tools.json')).tools;
  const shipped = {
    hosted: lock.hostedMcpToolAllowlist.map((name) => ({ name })),
    classic: lock.publicToolAllowlist.map((name) => ({ name, scopes: lock.publicScopeContract[name] })),
    openai,
    claude: claude.filter((tool) => tool.listedFor === 'all_users'),
    claudeApply: claude,
  };
  const outside = new Set();
  for (const server of SERVERS) {
    const names = new Set(shipped[server].map(({ name }) => name));
    for (const name of Object.keys(servers[server])) {
      if (names.has(name)) continue;
      assert.ok(server === 'hosted' && notInPackage.includes(name), `${server}: ${name} is not in this package and has no exception`);
      outside.add(name);
    }
    for (const tool of shipped[server]) {
      const recorded = servers[server][tool.name];
      assert.ok(recorded, `${server}: ${tool.name} is missing from the record`);
      for (const field of ['readOnlyHint', 'destructiveHint', 'scopes']) {
        if (tool[field] === undefined) continue;
        const expected = field === 'scopes' ? [...tool.scopes].sort() : tool[field];
        assert.deepEqual(recorded[field], expected, `${server}: ${tool.name} ${field} differ from this package`);
      }
    }
  }
  for (const name of notInPackage) assert.ok(outside.has(name), `${name} is an exception but this package lists it or no server has it`);
  return count(servers);
}

module.exports = { verifyHostedTools, checkRecord };

if (require.main === module) {
  const {
    TRACKLY_BACKEND_DIR: backendDir, TRACKLY_BACKEND_SHA: backendSha, TRACKLY_BACKEND_TOOL_LISTS: toolLists,
  } = process.env;
  try {
    const update = process.argv.includes('--update');
    assert.ok(backendDir || (!backendSha && !update), 'TRACKLY_BACKEND_DIR must be the close-ai checkout');
    if (backendDir) {
      const { counts, changes } = verifyHostedTools({ backendDir, backendSha, toolLists, update });
      console.log(`Hosted tools at ${backendSha}:`, counts);
      for (const change of changes) console.log(change);
    }
    console.log('Hosted tools record matches this package:', checkRecord());
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

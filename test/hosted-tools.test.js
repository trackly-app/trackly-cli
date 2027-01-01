'use strict';

const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { verifyHostedTools, checkRecord } = require('../scripts/verify-hosted-tools');

const ROOT = path.join(__dirname, '..');
const SERVERS = ['hosted', 'classic', 'openai', 'claude', 'claudeApply'];
const FILES = Object.fromEntries(SERVERS.map((server) => [server, `lists/${server}.json`]));
const LISTS = SERVERS.map((server) => `${server}=${FILES[server]}`).join(',');
const tool = (name, over = {}) => ({
  name,
  inputSchema: { type: 'object', properties: { limit: { type: 'number' } }, required: ['limit'] },
  annotations: { readOnlyHint: true, destructiveHint: false },
  _meta: { securitySchemes: [{ type: 'oauth2', scopes: ['tracking:read', 'jobs:read'] }] },
  ...over,
});
const baseLists = () => Object.fromEntries(Object.keys(FILES).map((server) => [server, [tool('a'), tool('b')]]));

function backend(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hosted-tools-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.test',
    '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { encoding: 'utf8' }).trim();
  git('init', '-q');
  const commit = (lists, { onMain = true } = {}) => {
    for (const [server, file] of Object.entries(FILES)) {
      const target = path.join(dir, file);
      fs.rmSync(target, { force: true });
      if (lists[server] === undefined) continue;
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, JSON.stringify(lists[server]));
    }
    git('add', '-A');
    git('commit', '-q', '--allow-empty', '-m', 'x');
    const sha = git('rev-parse', 'HEAD');
    if (onMain) git('update-ref', 'refs/remotes/origin/main', sha);
    return sha;
  };
  const recordPath = path.join(dir, 'record.json');
  return { commit, recordPath, run: (backendSha, update, toolLists = LISTS) => verifyHostedTools({ backendDir: dir, backendSha, toolLists, recordPath, update }) };
}

function recorded(t) {
  const repo = backend(t);
  repo.run(repo.commit(baseLists()), true);
  return repo;
}

for (const [label, change, expected] of [
  ['an added tool', (l) => l.hosted.push(tool('c')), /hosted: c was added/],
  ['a removed tool', (l) => l.openai.pop(), /openai: b was removed/],
  ['a changed input schema', (l) => { l.classic[0].inputSchema.required = []; }, /classic: a changed: inputSchemaSha256/],
  ['a changed read-only hint', (l) => { l.claude[0].annotations.readOnlyHint = false; }, /claude: a changed: readOnlyHint/],
  ['a changed destructive hint', (l) => { l.claude[1].annotations.destructiveHint = true; }, /claude: b changed: destructiveHint/],
  ['a changed scope', (l) => { l.claudeApply[0]._meta.securitySchemes[0].scopes = ['jobs:read']; }, /claudeApply: a changed: scopes/],
]) {
  test(`the check names ${label}`, (t) => {
    const repo = recorded(t);
    const lists = baseLists();
    change(lists);
    assert.throws(() => repo.run(repo.commit(lists)), expected);
  });
}

test('the check accepts another order of keys, tools and scopes', (t) => {
  const repo = recorded(t);
  const lists = baseLists();
  lists.hosted.reverse();
  lists.hosted[0].inputSchema = { required: ['limit'], properties: { limit: { type: 'number' } }, type: 'object' };
  lists.openai[0]._meta.securitySchemes[0].scopes.reverse();
  assert.equal(repo.run(repo.commit(lists)).counts.hosted, 2);
});

test('the check refuses a missing, empty, malformed or ambiguous list', (t) => {
  const repo = recorded(t);
  for (const [value, expected] of [
    [undefined, /lists\/hosted\.json/],
    [[], /hosted: the tool list is empty/],
    [{ tools: [] }, /hosted: the tool list is not an array/],
    [[tool('a'), tool('a')], /hosted: a is listed twice/],
    [[tool('a', { inputSchema: undefined }), tool('b')], /hosted: a has no input schema/],
  ]) {
    assert.throws(() => repo.run(repo.commit({ ...baseLists(), hosted: value })), expected);
  }
  assert.throws(() => repo.run(repo.commit({ ...baseLists(), openai: [tool('a', { _meta: {} }), tool('b')] })),
    /openai: a must have exactly one oauth2 security scheme/);
});

test('the check refuses any sign-in entry other than one oauth2 scheme', (t) => {
  const repo = recorded(t);
  const scopes = ['jobs:read', 'tracking:read'];
  for (const securitySchemes of [
    [{ type: 'oauth2', scopes }, { type: 'noauth' }],
    [{ type: 'noauth', scopes }],
    [{ type: 'oauth2', scopes, optional: true }],
    { type: 'noauth' },
  ]) {
    for (const server of ['classic', 'hosted']) {
      assert.throws(() => repo.run(repo.commit({ ...baseLists(), [server]: [tool('a', { _meta: { securitySchemes } }), tool('b')] })),
        new RegExp(`${server}: a must have exactly one oauth2 security scheme`));
    }
  }
  for (const server of ['classic', 'hosted']) {
    const lists = { ...baseLists(), [server]: [tool('a', { securitySchemes: [{ type: 'noauth' }] }), tool('b')] };
    assert.throws(() => repo.run(repo.commit(lists)), new RegExp(`${server}: a has security schemes outside _meta`));
  }
});

test('the check refuses a commit that is not a full SHA on origin/main', (t) => {
  const repo = recorded(t);
  const sha = repo.commit(baseLists());
  for (const bad of [undefined, 'main', sha.slice(0, 12), `-x${sha.slice(2)}`, sha.toUpperCase().replace(/^./, 'A')]) {
    assert.throws(() => repo.run(bad), /full 40-character/);
  }
  assert.throws(() => repo.run(repo.commit(baseLists(), { onMain: false })), /not on origin\/main/);
});

test('the check refuses a set of list paths that is not complete', (t) => {
  const repo = recorded(t);
  const sha = repo.commit(baseLists());
  for (const bad of ['', LISTS.replace(/,claudeApply=.*/, ''), LISTS.replace('openai=', 'other='), `${LISTS},hosted=lists/classic.json`,
    LISTS.replace('lists/claude.json', '')]) {
    assert.throws(() => repo.run(sha, false, bad), /TRACKLY_BACKEND_TOOL_LISTS must name one path for each of hosted, classic, openai, claude, claudeApply/);
  }
});

test('an update writes the same bytes again and keeps the reviewed exceptions', (t) => {
  const repo = recorded(t);
  const record = JSON.parse(fs.readFileSync(repo.recordPath, 'utf8'));
  record.notInPackage = ['b'];
  fs.writeFileSync(repo.recordPath, JSON.stringify(record));
  const sha = repo.commit(baseLists());
  repo.run(sha, true);
  const first = fs.readFileSync(repo.recordPath, 'utf8');
  repo.run(sha, true);
  assert.equal(fs.readFileSync(repo.recordPath, 'utf8'), first);
  assert.deepEqual(JSON.parse(first).notInPackage, ['b']);
  assert.equal(JSON.parse(first).commit, sha);
  const lists = baseLists();
  lists.hosted[0].inputSchema.required = [];
  assert.deepEqual(repo.run(repo.commit(lists), true).changes, ['hosted: a changed: inputSchemaSha256']);
});

test('the checked-in record matches the tool lists that this package ships', () => {
  const counts = checkRecord();
  assert.deepEqual(counts, { hosted: 65, classic: 23, openai: 40, claude: 21, claudeApply: 37 });
});

test('a tool outside the package lists needs a named exception', (t) => {
  const source = path.join(ROOT, 'plugins', 'trackly', 'hosted-tools.json');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hosted-record-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const recordPath = path.join(dir, 'record.json');
  const write = (change) => {
    const record = JSON.parse(fs.readFileSync(source, 'utf8'));
    change(record);
    fs.writeFileSync(recordPath, JSON.stringify(record));
  };
  write((r) => { r.notInPackage = []; });
  assert.throws(() => checkRecord({ recordPath }), /hosted: trackly_update_tracker_from_email is not in this package/);
  write((r) => { r.notInPackage.push('trackly_search_jobs'); });
  assert.throws(() => checkRecord({ recordPath }), /trackly_search_jobs is an exception but/);
  write((r) => { r.servers.classic.trackly_update_tracker_from_email = r.servers.classic.trackly_get_job; });
  assert.throws(() => checkRecord({ recordPath }), /classic: trackly_update_tracker_from_email is not in this package/);
  write((r) => { delete r.servers.classic.trackly_get_job; });
  assert.throws(() => checkRecord({ recordPath }), /classic: trackly_get_job is missing/);
  write((r) => { r.servers.openai.trackly_search_jobs.scopes = []; });
  assert.throws(() => checkRecord({ recordPath }), /openai: trackly_search_jobs scopes differ/);
});

test('the old source verifier runs only its offline check from the command line', () => {
  const result = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'verify-hosted-contract.js')], {
    encoding: 'utf8', env: { ...process.env, TRACKLY_BACKEND_DIR: path.join(ROOT, 'no-such-backend') },
  });
  assert.equal(result.status, 0, result.stderr);
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createTempConfigDir, runCli, withEnv } = require('./helpers');
const { ANALYTICS_ID_FILE, installAnalyticsId } = require('../lib/analytics-id');
const client = require('../lib/client');
const { configureMcpAnalytics } = require('../mcp/analytics');

const ID = /^mcp-anon-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// One start of the MCP server: its own SDK handle and relay, one event captured. Returns the ids the server received.
async function start({ share = true, fetchImpl, env = {} } = {}) {
  const sent = [];
  let relay;
  let options;
  const result = configureMcpAnalytics({ _registeredTools: {} }, {
    env,
    fetch: fetchImpl || (async (url, request) => {
      if (String(url).endsWith('/analytics-preference')) {
        return { ok: true, async json() { return { shareUsageAnalytics: share }; } };
      }
      sent.push(JSON.parse(request.body));
      return { ok: true };
    }),
    loadSdk: () => ({
      instrument(_server, given, sdkOptions) {
        relay = given;
        options = sdkOptions;
        return { capture() {} };
      },
    }),
  });
  if (env.TRACKLY_MCP_ANALYTICS_DISABLED) return { result, sent };
  assert.equal(result.enabled, true);
  const capture = async () => {
    relay.capture({ event: '$mcp_initialize', distinctId: options.identify.distinctId, properties: {} });
    await relay.flush();
  };
  await capture();
  return { result, sent, capture };
}

function inConfigDir(callback) {
  const dir = createTempConfigDir();
  return withEnv({
    TRACKLY_CONFIG_DIR: dir, TRACKLY_API_KEY: undefined, TRACKLY_BASE_URL: 'https://closeai.mba',
  }, () => callback(dir, path.join(dir, ANALYTICS_ID_FILE)));
}

test('two starts on one computer send the same id', () => inConfigDir(async (_dir, file) => {
  const first = await start();
  const second = await start();
  assert.match(first.sent[0].distinctId, ID);
  assert.equal(second.sent[0].distinctId, first.sent[0].distinctId);
  assert.equal(fs.readFileSync(file, 'utf8').trim(), first.sent[0].distinctId);
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
}));

test('an account that opted out sends nothing and leaves no id file', () => inConfigDir(async (dir) => {
  client.saveConfig({ apiKey: 'trk_test_opted_out' });
  const { sent } = await start({ share: false });
  assert.deepEqual(sent, []);
  assert.deepEqual(fs.readdirSync(dir), ['config.json']);
}));

test('an unknown preference sends nothing and leaves no id file', () => inConfigDir(async (dir) => {
  client.saveConfig({ apiKey: 'trk_test_unknown' });
  const urls = [];
  await start({ fetchImpl: async (url) => { urls.push(String(url)); return { ok: false }; } });
  assert.equal(urls.length, 1);
  assert.deepEqual(fs.readdirSync(dir), ['config.json']);
}));

test('a signed-in account that shares analytics uses the saved id', () => inConfigDir(async (_dir, file) => {
  client.saveConfig({ apiKey: 'trk_test_sharing' });
  const { sent } = await start();
  assert.equal(sent[0].distinctId, fs.readFileSync(file, 'utf8').trim());
}));

test('a key from the environment neither uses nor writes the saved id', () => inConfigDir(async (dir) => {
  const signedOut = await start();
  await withEnv({ TRACKLY_API_KEY: 'trk_test_environment' }, async () => {
    const first = await start();
    await first.capture();
    const second = await start();
    assert.match(first.sent[0].distinctId, ID);
    assert.equal(first.sent[1].distinctId, first.sent[0].distinctId);
    assert.equal(new Set([signedOut, first, second].map((one) => one.sent[0].distinctId)).size, 3);
  });
  assert.equal(installAnalyticsId(dir, 'fallback'), signedOut.sent[0].distinctId);
}));

test('analytics disabled by the environment sends nothing and leaves no id file', () => inConfigDir(async (dir) => {
  const { result, sent } = await start({ env: { TRACKLY_MCP_ANALYTICS_DISABLED: '1' } });
  assert.equal(result.enabled, false);
  assert.deepEqual(sent, []);
  assert.deepEqual(fs.readdirSync(dir), []);
}));

test('a config folder that cannot be written falls back to a random id for that start', () => inConfigDir(async (dir) => {
  const { writeFileSync } = fs;
  fs.writeFileSync = () => { throw Object.assign(new Error('EROFS'), { code: 'EROFS' }); };
  try {
    const first = await start();
    await first.capture();
    const second = await start();
    assert.match(first.sent[0].distinctId, ID);
    assert.equal(first.sent[1].distinctId, first.sent[0].distinctId);
    assert.match(second.sent[0].distinctId, ID);
    assert.notEqual(second.sent[0].distinctId, first.sent[0].distinctId);
  } finally {
    fs.writeFileSync = writeFileSync;
  }
  assert.deepEqual(fs.readdirSync(dir), []);
}));

// Windows reports a missing file here (ENOENT), so there the relay sees no config instead of an unreadable one.
test('a config folder that is a file sends nothing', { skip: process.platform === 'win32' }, () => inConfigDir(async (dir) => {
  const notAFolder = path.join(dir, 'file');
  fs.writeFileSync(notAFolder, '');
  await withEnv({ TRACKLY_CONFIG_DIR: notAFolder }, async () => {
    assert.deepEqual((await start()).sent, []);
  });
}));

test('an unreadable or read-only id file falls back and is left alone', () => inConfigDir((dir, file) => {
  for (const [method, code] of [['readFileSync', 'EACCES'], ['writeFileSync', 'EROFS'], ['linkSync', 'EPERM']]) {
    const original = fs[method];
    fs[method] = () => { throw Object.assign(new Error(code), { code }); };
    try {
      assert.equal(installAnalyticsId(dir, 'fallback'), 'fallback', method);
    } finally {
      fs[method] = original;
    }
    assert.equal(fs.existsSync(file), false, method);
    assert.deepEqual(fs.readdirSync(dir), [], `${method} left a file behind`);
  }
}));

test('a damaged id file is replaced', () => inConfigDir((dir, file) => {
  fs.writeFileSync(file, 'someone@example.com');
  const id = installAnalyticsId(dir, 'fallback');
  assert.match(id, ID);
  assert.equal(installAnalyticsId(dir, 'fallback'), id);
}));

test('many starts at once end with one id', () => inConfigDir(async (dir, file) => {
  const script = `const { installAnalyticsId } = require(${JSON.stringify(require.resolve('../lib/analytics-id'))});
    process.stdin.once('data', () => { process.stdout.write(installAnalyticsId(${JSON.stringify(dir)}, 'fallback')); process.exit(0); });
    process.stderr.write('ready');`;
  const children = Array.from({ length: 6 }, () => spawn(process.execPath, ['-e', script]));
  await Promise.all(children.map((child) => new Promise((resolve) => { child.stderr.once('data', resolve); })));
  const ids = await Promise.all(children.map((child) => new Promise((resolve) => {
    let out = '';
    child.stdout.on('data', (chunk) => { out += chunk; });
    child.once('close', () => resolve(out));
    child.stdin.write('go');
  })));
  assert.match(ids[0], ID);
  assert.deepEqual([...new Set(ids)], [fs.readFileSync(file, 'utf8').trim()]);
  assert.deepEqual(fs.readdirSync(dir), [ANALYTICS_ID_FILE]);
}));

test('the id holds nothing about the person or the computer', () => inConfigDir((dir, file) => {
  installAnalyticsId(dir, 'fallback');
  const text = fs.readFileSync(file, 'utf8');
  assert.match(text.trim(), ID);
  for (const known of [os.hostname(), os.userInfo().username, dir]) assert.equal(text.includes(known), false);
}));

// The server ties an id to one account and refuses it for another, and signed-out use must not join an account.
test('signing out or losing the sign-in starts a new id', () => inConfigDir(async (dir) => {
  for (const [name, signOut] of [
    ['removeCredentials all', () => client.removeCredentials({ scope: 'all' })],
    ['removeCredentials oauth', () => client.removeCredentials({ scope: 'oauth' })],
    ['removeCredentials apiKey', () => client.removeCredentials({ scope: 'apiKey' })],
    ['clearConfig', () => client.clearConfig()],
    ['clearOAuthTokens', () => client.clearOAuthTokens()],
  ]) {
    client.saveConfig({ token: 'one', refreshToken: 'two', apiKey: 'trk_three', baseUrl: 'https://closeai.mba' });
    const before = installAnalyticsId(dir, 'fallback');
    await signOut();
    assert.notEqual(installAnalyticsId(dir, 'fallback'), before, name);
  }
}));

test('a running server follows a new sign-in', () => inConfigDir(async () => {
  const server = await start();
  client.clearAnalyticsId();
  await server.capture();
  assert.notEqual(server.sent[1].distinctId, server.sent[0].distinctId);
}));

test('a new token for the same sign-in keeps the id', () => inConfigDir((dir) => {
  client.saveConfig({ token: 'one', refreshToken: 'two' });
  const before = installAnalyticsId(dir, 'fallback');
  client.saveConfig({ token: 'three', refreshToken: 'four' });
  assert.equal(installAnalyticsId(dir, 'fallback'), before);
}));

test('a new API key starts a new id, saving the same key again does not', () => inConfigDir(async (dir) => {
  const env = { TRACKLY_CONFIG_DIR: dir };
  await runCli(['config', '--api-key', 'trk_aaaaaaaaaaaa'], env);
  const first = installAnalyticsId(dir, 'fallback');
  assert.equal((await runCli(['config', '--api-key', 'trk_aaaaaaaaaaaa'], env)).code, 0);
  assert.equal(installAnalyticsId(dir, 'fallback'), first);
  await runCli(['config', '--api-key', 'trk_bbbbbbbbbbbb'], env);
  assert.notEqual(installAnalyticsId(dir, 'fallback'), first);
}));

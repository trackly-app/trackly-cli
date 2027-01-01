'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const babelParser = require('@babel/parser');
const contract = require('../contracts/trackly-apply-tools.json');
const fixture = require('../plugins/trackly/hosted-contract-fixture.json');
const lock = require('../plugins/trackly/skill-lock.json');
const { createServer } = require('../mcp/server');

const HOSTED_ONLY = ['trackly_chat'];
const LOCAL_ONLY = [
  'trackly_lint_application_text',
  'trackly_diagnose_local_path',
  'trackly_validate_apply_tab_keep_set',
  'trackly_validate_apply_resume_upload',
];
const POSITION_FIELDS = new Set(['start', 'end', 'loc', 'range', 'raw', 'extra', 'comments', 'errors',
  'leadingComments', 'trailingComments', 'innerComments']);

const source = fs.readFileSync(path.join(__dirname, '..', 'mcp', 'apply-tools.js'), 'utf8').replace(/\r\n/g, '\n');
const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');

function topLevel(text, name) {
  const found = babelParser.parse(text, { sourceType: 'unambiguous', plugins: ['typescript'] }).program.body
    .filter((node) => node.id?.name === name || node.declarations?.some(({ id }) => id.name === name));
  assert.equal(found.length, 1, `${name} must be defined once`);
  return found[0];
}

function withoutPositions(value) {
  if (value instanceof RegExp) return { pattern: value.source, flags: value.flags };
  if (Array.isArray(value)) return value.map(withoutPositions);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => !POSITION_FIELDS.has(key))
    .map(([key, child]) => [key, withoutPositions(child)]));
}

function helperDigest(text, name) {
  const node = topLevel(text, name);
  return sha256(JSON.stringify(withoutPositions(node.declarations?.[0].init ?? node)));
}

const definition = (text, name) => text.slice(topLevel(text, name).start, topLevel(text, name).end);

test('the checkpoint helpers match the digests in the Apply contract', () => {
  const names = Object.keys(contract.schemaDigests);
  assert.ok(names.length);
  for (const name of names) {
    assert.equal(helperDigest(source, name), contract.schemaDigests[name], name);
    const changed = source.replace(definition(source, name), (text) => text.replace('{', '{ void 0;'));
    assert.notEqual(helperDigest(changed, name), contract.schemaDigests[name], `${name} changed`);
  }
});

test('the named Apply schemas match their exact-byte locks', () => {
  const locks = lock.publicExecutableContract.namedApplySchemaSha256.localMcpApplyTools;
  assert.deepEqual(Object.keys(locks).sort(), [
    'applyExecutionDispositionSchema',
    'startApplyRunInputSchema',
    'startApplyRunSchema',
    'truthCertificationCommon',
    'truthCertificationInputSchema',
    'truthCertificationSchema',
  ]);
  for (const [name, digest] of Object.entries(locks)) assert.equal(sha256(definition(source, name)), digest, name);
});

test('the Apply adapter accepts only short machine codes', () => {
  assert.equal(definition(source, 'SAFE_OBSERVATION_CODE'),
    'const SAFE_OBSERVATION_CODE = /^[a-z0-9][a-z0-9_:-]{0,99}$/;');
});

test('the running MCP server lists exactly the locked hosted tools and the local-only tools', () => {
  const expected = [...lock.hostedMcpToolAllowlist.filter((name) => !HOSTED_ONLY.includes(name)), ...LOCAL_ONLY];
  assert.deepEqual(Object.keys(createServer()._registeredTools).sort(), expected.sort());
});

test('the captured hosted record agrees with the packaged lock and contract', () => {
  const executable = lock.publicExecutableContract;
  assert.equal(fixture.applyContractVersion, contract.sharedContractVersion || contract.contractVersion);
  assert.deepEqual(fixture.publicTools, lock.publicToolAllowlist.map((name) => (
    [name, executable.descriptorSha256[name], executable.handlerSha256[name]])));
  assert.deepEqual(Object.keys(lock.publicScopeContract).sort(), [...lock.publicToolAllowlist].sort());
  assert.deepEqual(fixture.hostedMcpToolNames, lock.hostedMcpToolAllowlist);
  assert.deepEqual(fixture.hostedPluginLifecycle, lock.publicLifecycleContract);
});

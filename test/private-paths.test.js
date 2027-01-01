'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
// This package has no TypeScript, so a .ts or .tsx file name points at a private repository.
const PRIVATE = /[\w}*-]\.tsx?\b|\/__tests__\/|\/close-ai\/(?:blob|tree|pull|issues|commit)\/|\/close-ai#\d/;
const NOT_CLEAN_YET = new Set([
  'contracts/feed-filters/fixtures.json',
  'contracts/feed-filters/params.json',
  'scripts/verify-candidate-contract.js',
  'scripts/verify-hosted-contract.js',
  'scripts/verify-hosted-resume-contract.js',
  'scripts/verify-job-contract.js',
  'scripts/verify-review-auth-contract.js',
  'test/apply-contract.test.js',
  'test/candidate-contract.test.js',
  'test/job-contract.test.js',
  'test/plugin-package.test.js',
]);

test('no file names a private source path or links into the private backend repository', () => {
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean);
  const found = [];
  const clean = new Set(NOT_CLEAN_YET);
  for (const file of files) {
    if (file === 'test/private-paths.test.js' || /(^|\/)(npm-shrinkwrap|package-lock)\.json$/.test(file)) continue;
    const full = path.join(ROOT, file);
    if (!fs.existsSync(full)) continue;
    fs.readFileSync(full, 'utf8').split('\n').forEach((line, index) => {
      if (!PRIVATE.test(line)) return;
      clean.delete(file);
      if (!NOT_CLEAN_YET.has(file)) found.push(`${file}:${index + 1}`);
    });
  }
  assert.deepEqual(found, []);
  assert.deepEqual([...clean], [], 'these files are clean now: remove them from NOT_CLEAN_YET');
});

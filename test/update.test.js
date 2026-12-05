'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  compareVersions,
  isNewerVersion,
  normalizeRepo,
  normalizeVersion,
} = require('../src/update');

test('normalizes GitHub repo inputs', () => {
  assert.equal(normalizeRepo('owner/repo'), 'owner/repo');
  assert.equal(normalizeRepo('https://github.com/owner/repo'), 'owner/repo');
  assert.equal(normalizeRepo('https://github.com/owner/repo.git'), 'owner/repo');
  assert.equal(normalizeRepo('git@github.com:owner/repo.git'), 'owner/repo');
  assert.equal(normalizeRepo('not a repo'), '');
  assert.equal(normalizeRepo(''), '');
});

test('normalizes and compares versions', () => {
  assert.equal(normalizeVersion('v0.4.1'), '0.4.1');
  assert.equal(compareVersions('0.4.0', '0.3.9'), 1);
  assert.equal(compareVersions('v0.4.0', '0.4.0'), 0);
  assert.equal(compareVersions('0.3.0', '0.4.0'), -1);
  assert.equal(compareVersions('0.4', '0.4.0'), 0);
  assert.equal(isNewerVersion('0.4.1', '0.4.0'), true);
  assert.equal(isNewerVersion('0.4.0', '0.4.0'), false);
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { BUILTIN_APPS, createCustomApp, isValidCustomApp, normalizeHttpsUrl } = require('../src/apps');

test('includes the requested social apps', () => {
  const ids = new Set(BUILTIN_APPS.map((item) => item.id));
  for (const id of ['zalo', 'whatsapp', 'telegram', 'messenger']) {
    assert.ok(ids.has(id), `Missing ${id}`);
  }
  assert.equal(ids.has('x'), false);
});

test('normalizes an HTTPS URL', () => {
  assert.equal(normalizeHttpsUrl('https://example.com'), 'https://example.com/');
});

test('rejects non-HTTPS URLs', () => {
  assert.throws(() => normalizeHttpsUrl('http://example.com'), /https/);
  assert.throws(() => normalizeHttpsUrl('javascript:alert(1)'), /https/);
  assert.throws(() => normalizeHttpsUrl('not a url'), /URL/);
});

test('rejects credentials embedded in a URL', () => {
  assert.throws(() => normalizeHttpsUrl('https://user:password@example.com'), /mật khẩu/);
});

test('creates a valid custom app', () => {
  const item = createCustomApp({ name: '  Reddit   Web ', url: 'https://www.reddit.com/' });
  assert.equal(item.name, 'Reddit Web');
  assert.match(item.id, /^custom-/);
  assert.equal(item.custom, true);
  assert.equal(isValidCustomApp(item), true);
});

test('rejects an empty or overly long custom app name', () => {
  assert.throws(() => createCustomApp({ name: ' ', url: 'https://example.com' }), /Tên app/);
  assert.throws(() => createCustomApp({ name: 'a'.repeat(41), url: 'https://example.com' }), /Tên app/);
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  MAX_ICON_BYTES,
  isIconData,
  pickFaviconUrl,
  toIconData,
} = require('../src/favicon');

test('picks HTTPS and valid data favicons', () => {
  assert.equal(
    pickFaviconUrl(['data:text/plain,no', 'https://example.com/favicon.ico']),
    'https://example.com/favicon.ico',
  );
  const data = 'data:image/png;base64,iVBORw0KGgo=';
  assert.equal(pickFaviconUrl([data]), data);
  assert.equal(pickFaviconUrl(['http://example.com/favicon.ico']), null);
  assert.equal(pickFaviconUrl(null), null);
});

test('validates icon data URLs and size limits', () => {
  assert.equal(isIconData('data:image/png;base64,iVBORw0KGgo='), true);
  assert.equal(isIconData('data:image/x-icon;base64,AAABAAEA'), true);
  assert.equal(isIconData('data:text/html;base64,PGgxPg=='), false);
  assert.equal(isIconData('https://example.com/favicon.ico'), false);
  assert.equal(isIconData(`data:image/png;base64,${'a'.repeat(200 * 1024)}`), false);
});

test('converts image buffers to data URLs', () => {
  const buffer = Buffer.from('icon');
  assert.equal(toIconData(buffer, 'image/png'), 'data:image/png;base64,aWNvbg==');
  assert.equal(toIconData(buffer, 'text/html'), null);
  assert.equal(toIconData(Buffer.alloc(0), 'image/png'), null);
  assert.equal(toIconData(Buffer.alloc(MAX_ICON_BYTES + 1), 'image/png'), null);
});

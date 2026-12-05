'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { extractUnreadCount } = require('../src/unread');

test('extracts common unread title formats', () => {
  assert.equal(extractUnreadCount('(3) WhatsApp'), 3);
  assert.equal(extractUnreadCount('Zalo (12)'), 12);
  assert.equal(extractUnreadCount('[5] Telegram'), 5);
  assert.equal(extractUnreadCount('Discord •'), 1);
  assert.equal(extractUnreadCount('Messenger ●'), 1);
});

test('ignores titles without unread markers', () => {
  assert.equal(extractUnreadCount('WhatsApp'), 0);
  assert.equal(extractUnreadCount(''), 0);
  assert.equal(extractUnreadCount(null), 0);
  assert.equal(extractUnreadCount('(0) WhatsApp'), 0);
});

test('uses a custom per-app pattern', () => {
  assert.equal(extractUnreadCount('Unread: 7', 'Unread:\\s*(\\d+)'), 7);
  assert.equal(extractUnreadCount('(4) WhatsApp', 'Unread:\\s*(\\d+)'), 4);
});

test('ignores invalid custom patterns and caps huge counts', () => {
  assert.equal(extractUnreadCount('(2) WhatsApp', '('), 2);
  assert.equal(extractUnreadCount('(99999) WhatsApp'), 9999);
});

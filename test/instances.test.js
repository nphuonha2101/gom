'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  MAX_ACCOUNTS,
  createInstance,
  isValidInstance,
  normalizeInstances,
} = require('../src/instances');

test('validates account instances', () => {
  const valid = {
    id: 'account-11111111-1111-4111-8111-111111111111',
    appId: 'zalo',
    name: 'Zalo 2',
    partition: 'persist:gom-22222222-2222-4222-8222-222222222222',
    createdAt: '2026-12-01T00:00:00.000Z',
  };
  assert.equal(isValidInstance(valid), true);
  assert.equal(isValidInstance({ ...valid, id: 'zalo-2' }), false);
  assert.equal(isValidInstance({ ...valid, partition: 'persist:socialdock-v1' }), false);
  assert.equal(isValidInstance({ ...valid, name: ' ' }), false);
});

test('normalizes and deduplicates instances', () => {
  const valid = {
    id: 'account-11111111-1111-4111-8111-111111111111',
    appId: 'zalo',
    name: '  Zalo   2 ',
    partition: 'persist:gom-22222222-2222-4222-8222-222222222222',
    createdAt: '2026-12-01T00:00:00.000Z',
  };
  const instances = normalizeInstances([
    valid,
    { ...valid, name: 'Zalo 3' },
    { ...valid, partition: 'persist:gom-33333333-3333-4333-8333-333333333333', id: 'account-33333333-3333-4333-8333-333333333333' },
    null,
  ]);
  assert.equal(instances.length, 2);
  assert.equal(instances[0].name, 'Zalo 2');
  assert.equal(instances[0].createdAt, valid.createdAt);
});

test('creates unique partitions and friendly names', () => {
  const base = { id: 'zalo', name: 'Zalo' };
  const first = createInstance(base, []);
  const second = createInstance(base, [first]);
  assert.match(first.id, /^account-/);
  assert.match(first.partition, /^persist:gom-/);
  assert.equal(first.name, 'Zalo (2)');
  assert.equal(second.name, 'Zalo (3)');
  assert.notEqual(first.id, second.id);
  assert.notEqual(first.partition, second.partition);
  assert.equal(isValidInstance(first), true);
  assert.equal(isValidInstance(second), true);
});

test('caps normalized account count', () => {
  const { randomUUID } = require('node:crypto');
  const list = Array.from({ length: MAX_ACCOUNTS + 2 }, (_, index) => ({
    id: `account-${randomUUID()}`,
    appId: 'zalo',
    name: `Zalo ${index + 2}`,
    partition: `persist:gom-${randomUUID()}`,
    createdAt: '',
  }));
  assert.equal(normalizeInstances(list).length, MAX_ACCOUNTS);
});

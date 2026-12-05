'use strict';

const { randomUUID } = require('node:crypto');

const MAX_ACCOUNTS = 30;
const ID_PATTERN = /^account-[a-f0-9-]{36}$/;
const PARTITION_PATTERN = /^persist:gom-[a-f0-9-]{36}$/;

function isValidInstance(value) {
  return Boolean(
    value
    && typeof value === 'object'
    && !Array.isArray(value)
    && typeof value.id === 'string'
    && ID_PATTERN.test(value.id)
    && typeof value.appId === 'string'
    && value.appId
    && typeof value.name === 'string'
    && value.name.trim()
    && value.name.length <= 40
    && typeof value.partition === 'string'
    && PARTITION_PATTERN.test(value.partition)
    && (value.createdAt === undefined || typeof value.createdAt === 'string'),
  );
}

function normalizeInstances(value) {
  if (!Array.isArray(value)) return [];
  const result = [];
  const ids = new Set();
  const partitions = new Set();

  for (const item of value) {
    if (!isValidInstance(item)) continue;
    if (ids.has(item.id) || partitions.has(item.partition)) continue;
    ids.add(item.id);
    partitions.add(item.partition);
    result.push({
      id: item.id,
      appId: item.appId,
      name: item.name.trim().replace(/\s+/g, ' '),
      partition: item.partition,
      createdAt: item.createdAt || '',
    });
    if (result.length >= MAX_ACCOUNTS) break;
  }

  return result;
}

function createInstance(base, existing, name) {
  const usedIds = new Set(existing.map((item) => item.id));
  const usedPartitions = new Set(existing.map((item) => item.partition));

  let id;
  do {
    id = `account-${randomUUID()}`;
  } while (usedIds.has(id));

  let partition;
  do {
    partition = `persist:gom-${randomUUID()}`;
  } while (usedPartitions.has(partition));

  const count = existing.filter((item) => item.appId === base.id).length + 2;
  const suffix = ` (${count})`;
  const baseName = String(base.name || 'App');
  const displayName = typeof name === 'string' && name.trim()
    ? name.trim().slice(0, 40)
    : `${baseName.slice(0, Math.max(1, 40 - suffix.length))}${suffix}`;

  return {
    id,
    appId: base.id,
    name: displayName,
    partition,
    createdAt: new Date().toISOString(),
  };
}

module.exports = {
  MAX_ACCOUNTS,
  createInstance,
  isValidInstance,
  normalizeInstances,
};

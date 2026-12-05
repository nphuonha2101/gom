'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { JsonStore } = require('../src/store');

test('serializes concurrent writes to the same JSON file', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'gom-store-'));
  const store = new JsonStore(directory);
  try {
    await Promise.all(
      Array.from({ length: 20 }, (_, index) => store.write('preferences.json', { index })),
    );
    assert.deepEqual(await store.read('preferences.json', null), { index: 19 });
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

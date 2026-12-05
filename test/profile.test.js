'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { JsonStore } = require('../src/store');
const {
  CURRENT_SCHEMA,
  backupConfig,
  migrateProfile,
  readJsonSafe,
} = require('../src/profile');

async function makeProfile() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'gom-profile-'));
}

async function cleanup(directory) {
  await fs.rm(directory, { recursive: true, force: true });
}

test('migrates a v1 profile, keeps unknown keys, and creates a backup', async () => {
  const directory = await makeProfile();
  const store = new JsonStore(directory);
  try {
    await store.write('preferences.json', {
      lastAppId: 'zalo',
      recentAppIds: ['zalo', 'zalo', '', 'whatsapp'],
      futureSetting: { keep: true },
    });

    const result = await migrateProfile({
      store,
      userDataDir: directory,
      appVersion: '0.1.1',
    });

    assert.equal(result.from, 1);
    assert.equal(result.to, CURRENT_SCHEMA);
    assert.equal(result.reason, 'migrated');

    const preferences = await store.read('preferences.json', null);
    assert.deepEqual(preferences.recentAppIds, ['zalo', 'whatsapp']);
    assert.deepEqual(preferences.futureSetting, { keep: true });

    const meta = await store.read('meta.json', null);
    assert.equal(meta.schemaVersion, CURRENT_SCHEMA);
    assert.equal(meta.appVersion, '0.1.1');

    const backups = await fs.readdir(path.join(directory, 'backups'));
    assert.equal(backups.length, 1);
    const backupPreferences = JSON.parse(
      await fs.readFile(
        path.join(directory, 'backups', backups[0], 'preferences.json'),
        'utf8',
      ),
    );
    assert.deepEqual(backupPreferences.recentAppIds, ['zalo', 'zalo', '', 'whatsapp']);
    assert.deepEqual(backupPreferences.futureSetting, { keep: true });
  } finally {
    await cleanup(directory);
  }
});

test('is idempotent and does not create another backup on the second run', async () => {
  const directory = await makeProfile();
  const store = new JsonStore(directory);
  try {
    await store.write('preferences.json', { lastAppId: 'zalo', recentAppIds: ['zalo'] });

    await migrateProfile({ store, userDataDir: directory, appVersion: '0.1.1' });
    const backupsAfterFirst = await fs.readdir(path.join(directory, 'backups'));
    const metaAfterFirst = await store.read('meta.json', null);

    const second = await migrateProfile({
      store,
      userDataDir: directory,
      appVersion: '0.1.2',
    });

    assert.equal(second.reason, 'current');
    assert.equal(second.skipped, true);
    assert.deepEqual(
      await fs.readdir(path.join(directory, 'backups')),
      backupsAfterFirst,
    );
    const metaAfterSecond = await store.read('meta.json', null);
    assert.equal(metaAfterSecond.schemaVersion, CURRENT_SCHEMA);
    assert.equal(metaAfterSecond.appVersion, '0.1.2');
    assert.equal(metaAfterSecond.migratedAt, metaAfterFirst.migratedAt);
  } finally {
    await cleanup(directory);
  }
});

test('does not migrate a profile created by a newer schema', async () => {
  const directory = await makeProfile();
  const store = new JsonStore(directory);
  try {
    await store.write('meta.json', { schemaVersion: 99, appVersion: '9.0.0' });
    await store.write('preferences.json', { lastAppId: 'zalo', future: true });

    const result = await migrateProfile({
      store,
      userDataDir: directory,
      appVersion: '0.1.1',
    });

    assert.equal(result.reason, 'newer-schema');
    assert.equal(result.skipped, true);
    assert.deepEqual(await store.read('preferences.json', null), {
      lastAppId: 'zalo',
      future: true,
    });
    const backups = await fs.readdir(path.join(directory, 'backups')).catch(() => []);
    assert.deepEqual(backups, []);
  } finally {
    await cleanup(directory);
  }
});

test('fresh profile gets metadata without an empty backup', async () => {
  const directory = await makeProfile();
  const store = new JsonStore(directory);
  try {
    const result = await migrateProfile({
      store,
      userDataDir: directory,
      appVersion: '0.1.1',
    });

    assert.equal(result.from, 1);
    assert.equal(result.to, CURRENT_SCHEMA);
    assert.equal(result.backup, null);
    assert.equal((await store.read('meta.json', null)).schemaVersion, CURRENT_SCHEMA);
    const backups = await fs.readdir(path.join(directory, 'backups')).catch(() => []);
    assert.deepEqual(backups, []);
  } finally {
    await cleanup(directory);
  }
});

test('quarantines corrupt JSON and restores the latest backup', async () => {
  const directory = await makeProfile();
  const store = new JsonStore(directory);
  try {
    await store.write('preferences.json', { lastAppId: 'zalo', zoomLevel: 1 });
    await backupConfig(directory, 'test');
    await fs.writeFile(path.join(directory, 'preferences.json'), '{broken', 'utf8');

    const restored = await readJsonSafe(store, directory, 'preferences.json', null);

    assert.deepEqual(restored, { lastAppId: 'zalo', zoomLevel: 1 });
    assert.deepEqual(
      await store.read('preferences.json', null),
      { lastAppId: 'zalo', zoomLevel: 1 },
    );
    const files = await fs.readdir(directory);
    assert.ok(files.some((name) => name.startsWith('preferences.json.corrupt-')));
  } finally {
    await cleanup(directory);
  }
});

test('quarantines corrupt JSON when no backup exists', async () => {
  const directory = await makeProfile();
  const store = new JsonStore(directory);
  try {
    await fs.writeFile(path.join(directory, 'custom-apps.json'), '{broken', 'utf8');

    const value = await readJsonSafe(store, directory, 'custom-apps.json', []);

    assert.deepEqual(value, []);
    const files = await fs.readdir(directory);
    assert.ok(files.some((name) => name.startsWith('custom-apps.json.corrupt-')));
  } finally {
    await cleanup(directory);
  }
});

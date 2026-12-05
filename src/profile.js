'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');

const CURRENT_SCHEMA = 2;
const BACKUP_LIMIT = 10;
const CONFIG_FILES = Object.freeze([
  'preferences.json',
  'custom-apps.json',
  'instances.json',
  'permissions.json',
  'window-state.json',
  'meta.json',
]);

function backupStamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

async function exists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function listBackups(userDataDir) {
  const root = path.join(userDataDir, 'backups');
  let entries;
  try {
    entries = await fs.readdir(root, { withFileTypes: true });
  } catch {
    return [];
  }

  return entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(root, entry.name))
    .sort((left, right) => path.basename(right).localeCompare(path.basename(left)));
}

async function pruneBackups(userDataDir) {
  const backups = await listBackups(userDataDir);
  await Promise.all(
    backups
      .slice(BACKUP_LIMIT)
      .map((directory) => fs.rm(directory, { recursive: true, force: true })),
  );
}

async function backupConfig(userDataDir, label = 'auto') {
  const safeLabel = String(label)
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'auto';
  const destination = path.join(userDataDir, 'backups', `${backupStamp()}-${safeLabel}`);
  let copied = 0;

  for (const name of CONFIG_FILES) {
    const source = path.join(userDataDir, name);
    if (!(await exists(source))) continue;
    await fs.mkdir(destination, { recursive: true });
    await fs.copyFile(source, path.join(destination, name));
    copied += 1;
  }

  if (copied === 0) {
    await fs.rm(destination, { recursive: true, force: true });
    return null;
  }

  await pruneBackups(userDataDir);
  return destination;
}

async function restoreConfig(userDataDir, backupDirectory) {
  for (const name of CONFIG_FILES) {
    const source = path.join(backupDirectory, name);
    if (!(await exists(source))) continue;
    await fs.copyFile(source, path.join(userDataDir, name));
  }
}

async function restoreLatestBackup(userDataDir, name) {
  const backups = await listBackups(userDataDir);
  for (const directory of backups) {
    const candidate = path.join(directory, name);
    if (!(await exists(candidate))) continue;
    try {
      const content = await fs.readFile(candidate, 'utf8');
      const value = JSON.parse(content);
      await fs.copyFile(candidate, path.join(userDataDir, name));
      return value;
    } catch {
      // Try the next backup instead of giving up on the whole profile.
    }
  }
  return undefined;
}

async function readJsonSafe(store, userDataDir, name, fallback) {
  try {
    return await store.read(name, fallback);
  } catch (error) {
    if (!(error instanceof SyntaxError) && error.name !== 'SyntaxError') throw error;

    const source = path.join(userDataDir, name);
    const quarantine = `${source}.corrupt-${Date.now()}`;
    try {
      await fs.rename(source, quarantine);
    } catch {
      // The file may already be gone; the fallback is still usable.
    }

    const restored = await restoreLatestBackup(userDataDir, name);
    return restored === undefined ? fallback : restored;
  }
}

async function runMigrationV2({ store, userDataDir }) {
  const preferences = await readJsonSafe(
    store,
    userDataDir,
    'preferences.json',
    null,
  );
  if (!preferences || typeof preferences !== 'object' || Array.isArray(preferences)) return;

  const recent = Array.isArray(preferences.recentAppIds) ? preferences.recentAppIds : [];
  const normalized = [];
  for (const item of recent) {
    if (typeof item !== 'string' || !item || normalized.includes(item)) continue;
    normalized.push(item);
  }
  if (normalized.length !== recent.length) {
    await store.write('preferences.json', { ...preferences, recentAppIds: normalized });
  }
}

const MIGRATIONS = Object.freeze([
  {
    version: 2,
    run: runMigrationV2,
  },
]);

async function migrateProfile({ store, userDataDir, appVersion }) {
  let meta = null;
  try {
    meta = await readJsonSafe(store, userDataDir, 'meta.json', null);
  } catch (error) {
    console.warn('Không đọc được meta.json:', error.message);
  }

  const storedVersion = Number(meta?.schemaVersion);
  const from = Number.isInteger(storedVersion) && storedVersion > 0 ? storedVersion : 1;

  if (from > CURRENT_SCHEMA) {
    return { from, to: from, skipped: true, reason: 'newer-schema' };
  }
  if (from === CURRENT_SCHEMA) {
    const nextAppVersion = String(appVersion || '');
    if (meta && nextAppVersion && meta.appVersion !== nextAppVersion) {
      await store.write('meta.json', {
        ...meta,
        appVersion: nextAppVersion,
        updatedAt: new Date().toISOString(),
      });
    }
    return { from, to: from, skipped: true, reason: 'current' };
  }

  const backup = await backupConfig(userDataDir, `pre-v${from}-to-v${CURRENT_SCHEMA}`);
  try {
    for (const migration of MIGRATIONS) {
      if (migration.version <= from || migration.version > CURRENT_SCHEMA) continue;
      await migration.run({ store, userDataDir });
    }
  } catch (error) {
    if (backup) {
      try {
        await restoreConfig(userDataDir, backup);
      } catch (restoreError) {
        error.restoreError = restoreError;
      }
    }
    error.backupPath = backup;
    throw error;
  }

  await store.write('meta.json', {
    schemaVersion: CURRENT_SCHEMA,
    appVersion: String(appVersion || ''),
    migratedAt: new Date().toISOString(),
  });

  return { from, to: CURRENT_SCHEMA, skipped: false, reason: 'migrated', backup };
}

module.exports = {
  CURRENT_SCHEMA,
  backupConfig,
  listBackups,
  migrateProfile,
  readJsonSafe,
  restoreConfig,
};

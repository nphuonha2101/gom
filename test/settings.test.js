'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  DEFAULT_PREFERENCES,
  getAppSettings,
  getMaxLiveApps,
  getZoomForApp,
  isAppMuted,
  normalizePreferences,
} = require('../src/settings');

test('normalizes missing preferences to defaults', () => {
  const preferences = normalizePreferences(null);
  assert.equal(preferences.lastAppId, DEFAULT_PREFERENCES.lastAppId);
  assert.equal(preferences.closeToTray, true);
  assert.equal(preferences.startHidden, false);
  assert.equal(preferences.autostart, false);
  assert.equal(preferences.dnd, false);
  assert.equal(preferences.globalShortcut, DEFAULT_PREFERENCES.globalShortcut);
  assert.equal(
    DEFAULT_PREFERENCES.globalShortcut,
    process.platform === 'win32' ? 'Ctrl+Shift+G' : 'Super+Shift+G',
  );
  assert.equal(preferences.globalShortcutEnabled, true);
  assert.equal(preferences.maxLiveApps, 3);
  assert.deepEqual(preferences.recentAppIds, []);
  assert.deepEqual(preferences.appSettings, {});
  assert.deepEqual(preferences.appOrder, []);
  assert.deepEqual(preferences.pinned, []);
  assert.equal(preferences.updateRepo, 'nphuonha2101/gom');
});

test('falls back to the default update repo when the setting is empty', () => {
  assert.equal(normalizePreferences({ updateRepo: '' }).updateRepo, 'nphuonha2101/gom');
  assert.equal(normalizePreferences({ updateRepo: 'owner/repo' }).updateRepo, 'owner/repo');
});

test('clamps numeric settings and preserves unknown keys', () => {
  const preferences = normalizePreferences({
    lastAppId: 'telegram',
    zoomLevel: 99,
    splitRatio: -1,
    maxLiveApps: 10,
    recentAppIds: ['zalo', 'zalo', '', 42, 'telegram'],
    appOrder: ['telegram', 'telegram', '', 'zalo'],
    pinned: ['zalo', 42, 'zalo'],
    futureSetting: { keep: true },
  });

  assert.equal(preferences.zoomLevel, 3);
  assert.equal(preferences.splitRatio, 0.2);
  assert.equal(preferences.maxLiveApps, 3);
  assert.deepEqual(preferences.recentAppIds, ['zalo', 'telegram']);
  assert.deepEqual(preferences.appOrder, ['telegram', 'zalo']);
  assert.deepEqual(preferences.pinned, ['zalo']);
  assert.deepEqual(preferences.futureSetting, { keep: true });
});

test('normalizes per-app settings and keeps unknown fields', () => {
  const preferences = normalizePreferences({
    appSettings: {
      zalo: { muted: true, zoom: 99, unreadPattern: '(\\d+)', future: 1 },
      broken: null,
      whatsapp: { muted: 'yes' },
    },
  });

  assert.deepEqual(preferences.appSettings.zalo, {
    muted: true,
    zoom: 3,
    unreadPattern: '(\\d+)',
    future: 1,
  });
  assert.deepEqual(preferences.appSettings.whatsapp, {});
  assert.equal(preferences.appSettings.broken, undefined);
});

test('reads per-app helpers', () => {
  const preferences = normalizePreferences({
    zoomLevel: 1,
    dnd: false,
    maxLiveApps: 2,
    appSettings: {
      zalo: { zoom: 1.5, muted: true },
      telegram: { zoom: -1 },
    },
  });

  assert.equal(getMaxLiveApps(preferences), 2);
  assert.equal(getZoomForApp(preferences, 'zalo'), 1.5);
  assert.equal(getZoomForApp(preferences, 'telegram'), -1);
  assert.equal(getZoomForApp(preferences, 'whatsapp'), 1);
  assert.equal(isAppMuted(preferences, 'zalo'), true);
  assert.equal(isAppMuted(preferences, 'telegram'), false);
  preferences.dnd = true;
  assert.equal(isAppMuted(preferences, 'telegram'), true);
  assert.deepEqual(getAppSettings(preferences, 'missing'), {});
});

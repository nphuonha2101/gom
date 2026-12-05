'use strict';

const DEFAULT_UPDATE_REPO = 'nphuonha2101/gom';
const DEFAULT_GLOBAL_SHORTCUT = process.platform === 'win32' ? 'Ctrl+Shift+G' : 'Super+Shift+G';

const DEFAULT_PREFERENCES = Object.freeze({
  lastAppId: 'zalo',
  zoomLevel: 0,
  recentAppIds: [],
  splitRatio: 0.5,
  closeToTray: true,
  startHidden: false,
  autostart: false,
  dnd: false,
  globalShortcut: DEFAULT_GLOBAL_SHORTCUT,
  globalShortcutEnabled: true,
  maxLiveApps: 3,
  appSettings: {},
  appOrder: [],
  pinned: [],
  updateRepo: DEFAULT_UPDATE_REPO,
});

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function clampInteger(value, min, max, fallback) {
  if (!Number.isFinite(value)) return fallback;
  return clamp(Math.trunc(value), min, max);
}

function normalizeAppSettings(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result = {};

  for (const [id, item] of Object.entries(value)) {
    if (!id || !item || typeof item !== 'object' || Array.isArray(item)) continue;
    const next = { ...item };
    if (typeof item.muted === 'boolean') next.muted = item.muted;
    else delete next.muted;
    if (Number.isFinite(item.zoom)) next.zoom = clamp(item.zoom, -2.5, 3);
    else delete next.zoom;
    if (typeof item.unreadPattern === 'string') next.unreadPattern = item.unreadPattern.slice(0, 200);
    else delete next.unreadPattern;
    result[id] = next;
  }

  return result;
}

function normalizeIdArray(value) {
  if (!Array.isArray(value)) return [];
  const result = [];
  for (const item of value) {
    if (typeof item !== 'string' || !item || result.includes(item)) continue;
    result.push(item);
  }
  return result;
}

function normalizePreferences(value) {
  const raw = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const recentAppIds = [];
  for (const item of Array.isArray(raw.recentAppIds) ? raw.recentAppIds : []) {
    if (typeof item !== 'string' || !item || recentAppIds.includes(item)) continue;
    recentAppIds.push(item);
  }

  return {
    ...raw,
    lastAppId: typeof raw.lastAppId === 'string' && raw.lastAppId
      ? raw.lastAppId
      : DEFAULT_PREFERENCES.lastAppId,
    zoomLevel: Number.isFinite(raw.zoomLevel)
      ? clamp(raw.zoomLevel, -2.5, 3)
      : DEFAULT_PREFERENCES.zoomLevel,
    recentAppIds,
    splitRatio: Number.isFinite(raw.splitRatio)
      ? clamp(raw.splitRatio, 0.2, 0.8)
      : DEFAULT_PREFERENCES.splitRatio,
    closeToTray: typeof raw.closeToTray === 'boolean'
      ? raw.closeToTray
      : DEFAULT_PREFERENCES.closeToTray,
    startHidden: typeof raw.startHidden === 'boolean'
      ? raw.startHidden
      : DEFAULT_PREFERENCES.startHidden,
    autostart: typeof raw.autostart === 'boolean'
      ? raw.autostart
      : DEFAULT_PREFERENCES.autostart,
    dnd: typeof raw.dnd === 'boolean' ? raw.dnd : DEFAULT_PREFERENCES.dnd,
    globalShortcut: typeof raw.globalShortcut === 'string' && raw.globalShortcut.trim()
      ? raw.globalShortcut.trim().slice(0, 80)
      : DEFAULT_PREFERENCES.globalShortcut,
    globalShortcutEnabled: typeof raw.globalShortcutEnabled === 'boolean'
      ? raw.globalShortcutEnabled
      : DEFAULT_PREFERENCES.globalShortcutEnabled,
    maxLiveApps: clampInteger(
      raw.maxLiveApps,
      1,
      3,
      DEFAULT_PREFERENCES.maxLiveApps,
    ),
    appSettings: normalizeAppSettings(raw.appSettings),
    appOrder: normalizeIdArray(raw.appOrder),
    pinned: normalizeIdArray(raw.pinned),
    updateRepo: typeof raw.updateRepo === 'string' && raw.updateRepo.trim()
      ? raw.updateRepo.trim().slice(0, 120)
      : DEFAULT_PREFERENCES.updateRepo,
  };
}

function getMaxLiveApps(preferences) {
  return clampInteger(
    preferences?.maxLiveApps,
    1,
    3,
    DEFAULT_PREFERENCES.maxLiveApps,
  );
}

function getAppSettings(preferences, id) {
  const value = preferences?.appSettings?.[id];
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function getZoomForApp(preferences, id) {
  const appSettings = getAppSettings(preferences, id);
  if (Number.isFinite(appSettings.zoom)) return clamp(appSettings.zoom, -2.5, 3);
  return Number.isFinite(preferences?.zoomLevel)
    ? clamp(preferences.zoomLevel, -2.5, 3)
    : 0;
}

function isAppMuted(preferences, id) {
  return Boolean(preferences?.dnd || getAppSettings(preferences, id).muted);
}

module.exports = {
  DEFAULT_PREFERENCES,
  clamp,
  getAppSettings,
  getMaxLiveApps,
  getZoomForApp,
  isAppMuted,
  normalizePreferences,
};

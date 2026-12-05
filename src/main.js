'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const {
  app,
  BrowserWindow,
  WebContentsView,
  session,
  shell,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  Notification,
  powerMonitor,
  screen,
  Tray,
} = require('electron');
const { autoUpdater } = require('electron-updater');
const { BUILTIN_APPS, createCustomApp, isValidCustomApp, normalizeHttpsUrl } = require('./apps');
const { isAuthPopupUrl, isSafePopupNavigation } = require('./auth');
const { MAX_ICON_BYTES, isIconData, pickFaviconUrl, toIconData } = require('./favicon');
const { MAX_ACCOUNTS, createInstance, isValidInstance, normalizeInstances } = require('./instances');
const { backupConfig, migrateProfile, readJsonSafe, restoreConfig } = require('./profile');
const { isNewerVersion, normalizeRepo } = require('./update');
const {
  getAppSettings,
  getMaxLiveApps,
  getZoomForApp,
  isAppMuted,
  normalizePreferences,
} = require('./settings');
const { JsonStore } = require('./store');
const { extractUnreadCount } = require('./unread');

app.setName('Gom');
if (process.platform === 'win32') app.setAppUserModelId('dev.gom.app');

process.on('unhandledRejection', (error) => {
  console.error('Unhandled rejection:', error);
});

const profileOverride = !app.isPackaged && process.env.GOM_PROFILE_DIR
  ? path.resolve(process.env.GOM_PROFILE_DIR)
  : null;
if (profileOverride) app.setPath('userData', profileOverride);

function migrateLegacyProfile() {
  try {
    const legacy = path.join(app.getPath('appData'), 'SocialDock');
    const current = path.join(app.getPath('appData'), 'Gom');
    if (fs.existsSync(legacy) && !fs.existsSync(current)) {
      fs.renameSync(legacy, current);
    }
  } catch (error) {
    console.warn('Không chuyển được dữ liệu phiên cũ:', error.message);
  }
}

if (!profileOverride) migrateLegacyProfile();

const RAIL_WIDTH = 64;
const TITLEBAR_HEIGHT = 42;
const SPLIT_GAP = 8;
const MAX_CUSTOM_APPS = 20;
const APP_PARTITION = 'persist:socialdock-v1';
const ASK_PERMISSIONS = new Set(['media', 'geolocation']);
const AUTOMATIC_PERMISSIONS = new Set([
  'clipboard-read',
  'clipboard-sanitized-write',
  'fullscreen',
  'notifications',
  'persistent-storage',
  'pointerLock',
  'keyboardLock',
]);

let mainWindow = null;
let webView = null;
let store = null;
let apps = [...BUILTIN_APPS];
let activeApp = null;
let preferences = normalizePreferences({});
let grantedPermissions = new Set();
let permissionEntries = [];
let viewEntries = new Map();
const authWindows = new Map();
const configuredSessions = new Set();
let splitState = { enabled: false, primaryId: null, secondaryId: null, ratio: 0.5 };
let tray = null;
let isQuitting = false;
let overlayOpen = false;
let trayHintShown = false;
let preloadTimer = null;
let registeredShortcut = null;
let findQuery = '';
const unreadByApp = new Map();
const webNotifications = new Map();
const notificationTags = new Map();
let downloadRecords = [];
const downloadItems = new Map();
let downloadCounter = 0;
let lastDownloadEmit = 0;
let updateStatus = { state: 'idle', message: '' };
let updaterReady = false;
const DEBUG_NOTIFY = process.env.GOM_DEBUG_NOTIFY === '1';
let navigationState = {
  appId: null,
  status: 'idle',
  message: '',
  loading: false,
  canGoBack: false,
  canGoForward: false,
  zoomPercent: 100,
};

function sendToRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function updateNavigationState(patch) {
  navigationState = { ...navigationState, ...patch };
  sendToRenderer('nav:state', navigationState);
}

function sendWindowState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  sendToRenderer('window:state', { maximized: mainWindow.isMaximized() });
}

function sendSplitState() {
  sendToRenderer('split:state', { ...splitState });
}

function applyWindowTheme() {
  const color = nativeTheme.shouldUseDarkColors ? '#141518' : '#f4f4f5';
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setBackgroundColor(color);
  for (const entry of viewEntries.values()) {
    if (!entry.view.webContents.isDestroyed()) entry.view.setBackgroundColor(color);
  }
}

function getAppIconPath() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'build', 'icon.png')
    : path.join(__dirname, '..', 'build', 'icon.png');
}

function showTrayHintOnce() {
  if (trayHintShown || !Notification.isSupported()) return;
  trayHintShown = true;
  new Notification({
    title: 'Gom vẫn đang chạy',
    body: 'Các app gần đây tiếp tục nhận thông báo. Mở lại từ khay hệ thống khi cần.',
  }).show();
}

function createTray() {
  if (tray) return;
  try {
    const image = nativeImage.createFromPath(getAppIconPath());
    tray = new Tray(image.isEmpty() ? getAppIconPath() : image.resize({ width: 22, height: 22 }));
    tray.setToolTip('Gom');
    refreshTrayMenu();
    updateTrayStatus();
    tray.on('click', showExistingWindow);
  } catch (error) {
    console.warn('Không tạo được biểu tượng khay:', error.message);
    tray = null;
  }
}

async function loadCustomAppsRaw() {
  try {
    const saved = await readJsonSafe(
      store,
      app.getPath('userData'),
      'custom-apps.json',
      [],
    );
    if (Array.isArray(saved)) return saved;

    if (saved !== null && saved !== undefined) {
      const source = path.join(app.getPath('userData'), 'custom-apps.json');
      try {
        fs.renameSync(source, `${source}.invalid-${Date.now()}`);
        console.warn('custom-apps.json không phải mảng; đã đổi tên để giữ nguyên dữ liệu.');
      } catch (error) {
        console.warn('Không đổi tên được custom-apps.json:', error.message);
      }
    }
    return [];
  } catch (error) {
    console.warn('Không đọc được danh sách app tùy chỉnh:', error.message);
    return [];
  }
}

function mapCustomApp(item) {
  const iconData = isIconData(item.iconData) ? item.iconData : undefined;
  return {
    id: item.id,
    name: item.name.trim().replace(/\s+/g, ' '),
    url: normalizeHttpsUrl(item.url),
    icon: 'custom',
    tone: Number.isInteger(item.tone) && item.tone >= 0 && item.tone < 8 ? item.tone : 0,
    custom: true,
    ...(iconData ? { iconData } : {}),
  };
}

async function loadCustomApps() {
  const saved = await loadCustomAppsRaw();
  return saved.filter(isValidCustomApp).slice(0, MAX_CUSTOM_APPS).map(mapCustomApp);
}

async function loadInstancesRaw() {
  try {
    const saved = await readJsonSafe(
      store,
      app.getPath('userData'),
      'instances.json',
      [],
    );
    return Array.isArray(saved) ? saved : [];
  } catch (error) {
    console.warn('Không đọc được danh sách tài khoản:', error.message);
    return [];
  }
}

async function loadInstances() {
  return normalizeInstances(await loadInstancesRaw());
}

async function saveCustomAppIcon(id, iconData) {
  if (!isIconData(iconData) || !findApp(id)) return;
  const raw = await loadCustomAppsRaw();
  let changed = false;
  const next = raw.map((item) => {
    if (!item || item.id !== id || !isValidCustomApp(item)) return item;
    if (item.iconData === iconData) return item;
    changed = true;
    return { ...item, iconData };
  });
  if (!changed) return;
  await store.write('custom-apps.json', next);
  await refreshApps();
}

async function captureFavicon(entry, favicons) {
  if (!entry.app.custom || entry.app.iconData || entry.faviconAttempted) return;
  const sourceId = entry.app.appId || entry.app.id;
  if (!findBaseApp(sourceId)) return;
  const url = pickFaviconUrl(favicons);
  if (!url) return;
  entry.faviconAttempted = true;

  if (url.startsWith('data:image/')) {
    if (isIconData(url)) await saveCustomAppIcon(sourceId, url);
    return;
  }

  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) return;
    const contentLength = Number(response.headers.get('content-length') || 0);
    if (contentLength > MAX_ICON_BYTES) return;
    const contentType = response.headers.get('content-type') || '';
    const buffer = Buffer.from(await response.arrayBuffer());
    const iconData = toIconData(buffer, contentType);
    if (!iconData || !isIconData(iconData)) return;
    if (!findBaseApp(sourceId)) return;
    await saveCustomAppIcon(sourceId, iconData);
  } catch (error) {
    console.warn('Không tải được favicon:', error.message);
  }
}

function orderApps(list) {
  const order = preferences.appOrder;
  const pinned = preferences.pinned;
  const fallback = new Map(list.map((item, index) => [item.id, index]));

  return [...list].sort((left, right) => {
    const leftPin = pinned.indexOf(left.id);
    const rightPin = pinned.indexOf(right.id);
    if (leftPin !== -1 || rightPin !== -1) {
      if (leftPin === -1) return 1;
      if (rightPin === -1) return -1;
      return leftPin - rightPin;
    }

    const leftOrder = order.indexOf(left.id);
    const rightOrder = order.indexOf(right.id);
    if (leftOrder !== -1 || rightOrder !== -1) {
      if (leftOrder === -1) return 1;
      if (rightOrder === -1) return -1;
      return leftOrder - rightOrder;
    }

    return fallback.get(left.id) - fallback.get(right.id);
  });
}

async function refreshApps() {
  const baseApps = [...BUILTIN_APPS, ...await loadCustomApps()].map((app) => ({
    ...app,
    appId: app.id,
    instance: false,
  }));
  const instances = (await loadInstances()).filter((instance) => (
    baseApps.some((app) => app.id === instance.appId)
  ));
  const accounts = instances.map((instance) => {
    const base = baseApps.find((app) => app.id === instance.appId);
    return {
      ...base,
      id: instance.id,
      appId: base.id,
      name: instance.name,
      partition: instance.partition,
      instance: true,
    };
  });

  apps = orderApps([...baseApps, ...accounts]);
  sendToRenderer('apps:changed', apps);
  return apps;
}

function findApp(id) {
  return apps.find((item) => item.id === id);
}

function findBaseApp(id) {
  return apps.find((item) => item.id === id && !item.instance) || null;
}

function savePreferences() {
  void store.write('preferences.json', preferences).catch((error) => {
    console.warn('Không lưu được tùy chọn:', error.message);
  });
}

function settingsPayload() {
  return {
    closeToTray: preferences.closeToTray,
    startHidden: preferences.startHidden,
    autostart: preferences.autostart,
    dnd: preferences.dnd,
    globalShortcut: preferences.globalShortcut,
    globalShortcutEnabled: preferences.globalShortcutEnabled,
    globalShortcutActive: Boolean(
      registeredShortcut
      && registeredShortcut === preferences.globalShortcut
      && preferences.globalShortcutEnabled,
    ),
    maxLiveApps: getMaxLiveApps(preferences),
    appSettings: preferences.appSettings,
    updateRepo: preferences.updateRepo,
    version: app.getVersion(),
    dataDir: app.getPath('userData'),
  };
}

function unreadPayload() {
  return {
    counts: Object.fromEntries(unreadByApp),
    total: [...unreadByApp.values()].reduce((sum, count) => sum + count, 0),
  };
}

function updateTrayStatus() {
  if (!tray) return;
  const total = [...unreadByApp.values()].reduce((sum, count) => sum + count, 0);
  const parts = ['Gom'];
  if (preferences.dnd) parts.push('DND');
  if (total > 0) parts.push(`${total} tin chưa đọc`);
  tray.setToolTip(parts.join(' · '));
  try {
    app.setBadgeCount(total);
  } catch {
    // Some Linux desktops do not expose a launcher badge.
  }
}

function buildTrayMenu() {
  return Menu.buildFromTemplate([
    {
      label: 'Mở Gom',
      click: showExistingWindow,
    },
    {
      label: 'Cài đặt…',
      click: () => {
        showExistingWindow();
        sendToRenderer('ui:open-settings');
      },
    },
    { type: 'separator' },
    {
      label: 'Tắt thông báo (DND)',
      type: 'checkbox',
      checked: preferences.dnd,
      click: (item) => setDnd(item.checked),
    },
    {
      label: 'Tải lại tất cả',
      click: () => reloadAllViews(),
    },
    { type: 'separator' },
    {
      label: 'Thoát Gom',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
}

function refreshTrayMenu() {
  if (!tray) return;
  tray.setContextMenu(buildTrayMenu());
}

function toggleMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isVisible() && !mainWindow.isMinimized() && mainWindow.isFocused()) {
    mainWindow.hide();
  } else {
    showExistingWindow();
  }
}

function applyGlobalShortcut(accelerator, enabled) {
  const previous = registeredShortcut;
  if (previous) {
    try {
      globalShortcut.unregister(previous);
    } catch {
      // The shortcut may already have been released by the desktop.
    }
    registeredShortcut = null;
  }

  if (!enabled) return true;

  const candidate = String(accelerator || '').trim();
  if (!candidate) return false;

  let registered = false;
  try {
    registered = globalShortcut.register(candidate, toggleMainWindow);
  } catch {
    registered = false;
  }

  if (registered) {
    registeredShortcut = candidate;
    return true;
  }

  if (previous) {
    try {
      if (globalShortcut.register(previous, toggleMainWindow)) registeredShortcut = previous;
    } catch {
      // Leave the shortcut unregistered; Settings will report the failure.
    }
  }
  return false;
}

function desktopExecArg(value) {
  const text = String(value);
  if (/^[A-Za-z0-9_./:@%+=,-]+$/.test(text)) return text;
  return `"${text.replace(/(["\\`$])/g, '\\$1')}"`;
}

function autostartExec() {
  if (process.env.APPIMAGE) return desktopExecArg(process.env.APPIMAGE);
  if (app.isPackaged) return desktopExecArg(app.getPath('exe'));
  return `${desktopExecArg(process.execPath)} ${desktopExecArg(app.getAppPath())}`;
}

function autostartFile() {
  return path.join(app.getPath('appData'), 'autostart', 'gom.desktop');
}

async function applyAutostart(enabled) {
  if (profileOverride) {
    if (enabled) console.warn('Bỏ qua autostart khi dùng GOM_PROFILE_DIR.');
    return;
  }
  if (!app.isPackaged) {
    if (enabled) console.warn('Autostart chỉ được ghi từ bản đóng gói.');
    return;
  }

  if (process.platform === 'win32') {
    app.setLoginItemSettings({
      openAtLogin: enabled,
      args: ['--hidden'],
    });
    return;
  }

  const file = autostartFile();
  if (!enabled) {
    try {
      await fs.promises.unlink(file);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    return;
  }

  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  const entry = [
    '[Desktop Entry]',
    'Type=Application',
    'Version=1.0',
    'Name=Gom',
    'Comment=Gom social and chat web apps into one window',
    `Exec=${autostartExec()} --hidden`,
    'Terminal=false',
    'X-GNOME-Autostart-enabled=true',
    '',
  ].join('\n');
  const temporary = `${file}.${process.pid}.tmp`;
  await fs.promises.writeFile(temporary, entry, 'utf8');
  await fs.promises.rename(temporary, file);
}

function applyMuteForEntry(entry) {
  if (!entry || entry.view.webContents.isDestroyed()) return;
  entry.view.webContents.setAudioMuted(isAppMuted(preferences, entry.app.id));
}

function applyDndAndMute() {
  for (const entry of viewEntries.values()) applyMuteForEntry(entry);
  if (preferences.dnd) closeAllNotifications();
  refreshTrayMenu();
  updateTrayStatus();
}

function setAppMuted(id, muted) {
  const appSettings = { ...preferences.appSettings };
  appSettings[id] = {
    ...getAppSettings(preferences, id),
    muted: Boolean(muted),
  };
  preferences = normalizePreferences({ ...preferences, appSettings });
  savePreferences();
  const entry = viewEntries.get(id);
  if (entry) applyMuteForEntry(entry);
  sendToRenderer('settings:changed', settingsPayload());
}

async function setDnd(value) {
  try {
    await updateSettings({ dnd: Boolean(value) });
  } catch (error) {
    console.warn('Không đổi được DND:', error.message);
    refreshTrayMenu();
    updateTrayStatus();
  }
}

async function updateSettings(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new Error('Cài đặt không hợp lệ.');
  }

  const next = normalizePreferences({ ...preferences, ...patch });
  const shortcutChanged = next.globalShortcut !== preferences.globalShortcut
    || next.globalShortcutEnabled !== preferences.globalShortcutEnabled;

  if (shortcutChanged && !applyGlobalShortcut(
    next.globalShortcut,
    next.globalShortcutEnabled,
  )) {
    throw new Error('Không đăng ký được phím tắt toàn cục.');
  }

  if (next.autostart !== preferences.autostart) {
    try {
      await applyAutostart(next.autostart);
    } catch (error) {
      if (shortcutChanged) {
        applyGlobalShortcut(preferences.globalShortcut, preferences.globalShortcutEnabled);
      }
      throw new Error(`Không cập nhật được tự khởi động: ${error.message}`);
    }
  }

  const previousMax = getMaxLiveApps(preferences);
  preferences = next;

  if (preferences.maxLiveApps < previousMax) {
    preferences = normalizePreferences({
      ...preferences,
      recentAppIds: preferences.recentAppIds.slice(0, preferences.maxLiveApps),
    });
    evictInactiveViews();
  }

  savePreferences();
  applyDndAndMute();
  sendToRenderer('settings:changed', settingsPayload());
  return settingsPayload();
}

function sendUpdateStatus(patch) {
  updateStatus = { ...updateStatus, ...patch };
  sendToRenderer('updates:status', updateStatus);
}

function updateErrorMessage(error) {
  const message = String(error?.message || error || 'Lỗi cập nhật.');
  if (/404/i.test(message)) {
    return 'Không tìm thấy repo hoặc bản phát hành trên GitHub (404).';
  }
  if (/ENOTFOUND|EAI_AGAIN|net::|ECONN/i.test(message)) {
    return 'Không kết nối được GitHub. Kiểm tra mạng rồi thử lại.';
  }
  return message.split('\n')[0].replace(/^Error:\s*/i, '').slice(0, 240) || 'Lỗi cập nhật.';
}

function setupUpdater() {
  if (updaterReady) return;
  updaterReady = true;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.on('checking-for-update', () => {
    sendUpdateStatus({ state: 'checking', message: 'Đang kiểm tra cập nhật…' });
  });
  autoUpdater.on('update-available', (info) => {
    sendUpdateStatus({
      state: 'available',
      message: `Có bản ${info.version}. Đang tải…`,
      latest: info.version,
    });
  });
  autoUpdater.on('update-not-available', (info) => {
    sendUpdateStatus({
      state: 'current',
      message: 'Bạn đang dùng bản mới nhất.',
      latest: info.version || app.getVersion(),
    });
  });
  autoUpdater.on('download-progress', (progress) => {
    const percent = Math.round(progress.percent || 0);
    sendUpdateStatus({
      state: 'downloading',
      message: `Đang tải bản mới · ${percent}%`,
      percent,
    });
  });
  autoUpdater.on('update-downloaded', async (info) => {
    try {
      await backupConfig(app.getPath('userData'), `pre-update-${info.version}`);
    } catch (error) {
      console.warn('Không backup được trước cập nhật:', error.message);
    }
    sendUpdateStatus({
      state: 'downloaded',
      message: `Đã tải ${info.version}. Khởi động lại để cập nhật.`,
      latest: info.version,
    });
    try {
      const result = await dialog.showMessageBox(mainWindow, {
        type: 'info',
        title: 'Cập nhật Gom',
        message: `Đã tải Gom ${info.version}.`,
        detail: 'Khởi động lại để hoàn tất cập nhật. Dữ liệu và phiên đăng nhập được giữ nguyên.',
        buttons: ['Để sau', 'Khởi động lại'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      });
      if (result.response === 1) {
        setImmediate(() => autoUpdater.quitAndInstall());
      }
    } catch {
      // The user can still install from Settings.
    }
  });
  autoUpdater.on('error', (error) => {
    sendUpdateStatus({
      state: 'error',
      message: updateErrorMessage(error),
    });
  });
}

async function checkForUpdates() {
  const repo = normalizeRepo(preferences.updateRepo);
  if (!repo) throw new Error('Chưa cấu hình repo GitHub (owner/repo).');
  if (!app.isPackaged) throw new Error('Chỉ kiểm tra cập nhật từ bản đóng gói.');

  if (process.platform === 'win32' || process.env.APPIMAGE) {
    setupUpdater();
    const [owner, name] = repo.split('/');
    autoUpdater.setFeedURL({
      provider: 'github',
      owner,
      repo: name,
    });
    sendUpdateStatus({ state: 'checking', message: 'Đang kiểm tra cập nhật…' });
    try {
      await autoUpdater.checkForUpdates();
    } catch (error) {
      throw new Error(updateErrorMessage(error));
    }
    return updateStatus;
  }

  sendUpdateStatus({ state: 'checking', message: 'Đang kiểm tra GitHub Releases…' });
  try {
    const response = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'Gom-Updater',
      },
    });
    if (!response.ok) throw new Error(`GitHub trả về ${response.status}.`);
    const release = await response.json();
    const latest = String(release.tag_name || '').replace(/^v/i, '');
    if (!latest) throw new Error('Release không có tag phiên bản.');
    if (!isNewerVersion(latest, app.getVersion())) {
      sendUpdateStatus({
        state: 'current',
        message: 'Bạn đang dùng bản mới nhất.',
        latest,
      });
      return updateStatus;
    }
    const rpmAsset = Array.isArray(release.assets)
      ? release.assets.find((asset) => /\.rpm$/i.test(asset.name))
      : null;
    const url = rpmAsset?.browser_download_url || release.html_url;
    sendUpdateStatus({
      state: 'available-manual',
      message: `Có bản ${latest}. Tải RPM để cập nhật.`,
      latest,
      url,
    });
    return updateStatus;
  } catch (error) {
    sendUpdateStatus({ state: 'error', message: updateErrorMessage(error) });
    throw new Error(updateErrorMessage(error));
  }
}

async function installUpdate() {
  if (process.platform !== 'win32' && !process.env.APPIMAGE) {
    throw new Error('Bản RPM cần tải và cài thủ công.');
  }
  await backupConfig(
    app.getPath('userData'),
    `pre-update-${updateStatus.latest || app.getVersion()}`,
  );
  setImmediate(() => autoUpdater.quitAndInstall());
  return true;
}


function reloadAllViews() {
  for (const entry of viewEntries.values()) {
    if (entry.view.webContents.isDestroyed()) continue;
    clearTimeout(entry.retryTimer);
    entry.retryTimer = null;
    entry.retryCount = 0;
    entry.crashed = false;
    entry.view.webContents.reload();
  }
}

function reloadFailedViews() {
  for (const entry of viewEntries.values()) {
    if (entry.view.webContents.isDestroyed()) continue;
    const url = entry.view.webContents.getURL();
    if (!entry.crashed && url && url !== 'about:blank') continue;
    clearTimeout(entry.retryTimer);
    entry.retryTimer = null;
    entry.retryCount = 0;
    entry.crashed = false;
    entry.view.webContents.reload();
  }
}

function startFind(text) {
  findQuery = String(text || '');
  if (!webView || webView.webContents.isDestroyed()) return false;
  if (!findQuery) {
    webView.webContents.stopFindInPage('clearSelection');
    sendToRenderer('find:result', { activeMatch: 0, matches: 0 });
    return true;
  }
  webView.webContents.findInPage(findQuery);
  return true;
}

function nextFind(forward = true) {
  if (!webView || webView.webContents.isDestroyed() || !findQuery) return false;
  webView.webContents.findInPage(findQuery, {
    findNext: true,
    forward: Boolean(forward),
  });
  return true;
}

function stopFind() {
  findQuery = '';
  if (webView && !webView.webContents.isDestroyed()) {
    webView.webContents.stopFindInPage('clearSelection');
  }
  sendToRenderer('find:result', { activeMatch: 0, matches: 0 });
}

function updateUnreadForEntry(entry, title) {
  if (!entry || entry.disposed) return;
  const pattern = getAppSettings(preferences, entry.app.id).unreadPattern;
  const count = extractUnreadCount(title, pattern);
  const previous = unreadByApp.get(entry.app.id) || 0;
  if (count === previous) return;
  if (count > 0) unreadByApp.set(entry.app.id, count);
  else unreadByApp.delete(entry.app.id);
  updateTrayStatus();
  sendToRenderer('apps:unread', unreadPayload());
}

function clearUnreadForApp(id) {
  if (!unreadByApp.delete(id)) return;
  updateTrayStatus();
  sendToRenderer('apps:unread', unreadPayload());
}

function setAppZoom(id, level) {
  if (!id) return;
  const value = Math.max(-2.5, Math.min(3, Number(level) || 0));
  const appSettings = { ...preferences.appSettings };
  appSettings[id] = { ...getAppSettings(preferences, id), zoom: value };
  preferences = normalizePreferences({
    ...preferences,
    zoomLevel: value,
    appSettings,
  });
  savePreferences();
}

function rememberRecentApp(id) {
  const previous = Array.isArray(preferences.recentAppIds) ? preferences.recentAppIds : [];
  preferences = {
    ...preferences,
    lastAppId: id,
    recentAppIds: [id, ...previous.filter((item) => item !== id && findApp(item))]
      .slice(0, getMaxLiveApps(preferences)),
  };
  savePreferences();
}

function createAppView(selected) {
  const partition = typeof selected.partition === 'string' ? selected.partition : APP_PARTITION;
  configureSession(session.fromPartition(partition));
  const view = new WebContentsView({
    webPreferences: {
      partition,
      preload: path.join(__dirname, 'app-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: true,
      safeDialogs: true,
    },
  });
  const entry = {
    app: selected,
    view,
    partition,
    lastUsed: Date.now(),
    crashed: false,
    errorMessage: '',
    retryCount: 0,
    retryTimer: null,
    faviconAttempted: false,
    disposed: false,
  };

  viewEntries.set(selected.id, entry);
  view.setBackgroundColor(nativeTheme.shouldUseDarkColors ? '#141518' : '#f4f4f5');
  mainWindow.contentView.addChildView(view);
  view.setVisible(false);
  layoutWebView();
  view.webContents.setZoomLevel(getZoomForApp(preferences, selected.id));
  setupNavigation(entry);
  setupContextMenu(entry);
  applyMuteForEntry(entry);
  void view.webContents.loadURL(selected.url).catch((error) => {
    if (entry.disposed || !view.webContents || view.webContents.isDestroyed()) return;
    entry.crashed = true;
    entry.errorMessage = error.message || 'Không tải được trang.';
    if (webView === view) updateNavigationFromEntry(entry);
  });
  return entry;
}

function disposeAppView(id) {
  const entry = viewEntries.get(id);
  if (!entry) return;
  entry.disposed = true;
  clearTimeout(entry.retryTimer);
  closeAuthWindowsForEntry(entry);
  closeNotificationsForEntry(entry);
  viewEntries.delete(id);
  clearUnreadForApp(id);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.contentView.removeChildView(entry.view);
  }
  if (!entry.view.webContents.isDestroyed()) {
    entry.view.webContents.close({ waitForBeforeUnload: false });
  }
  if (webView === entry.view) {
    webView = null;
    activeApp = null;
  }
}

function evictInactiveViews() {
  while (viewEntries.size > getMaxLiveApps(preferences)) {
    const oldest = [...viewEntries.values()]
      .filter((entry) => !isPaneApp(entry.app.id) && entry.view !== webView)
      .sort((left, right) => left.lastUsed - right.lastUsed)[0];
    if (!oldest) break;
    disposeAppView(oldest.app.id);
  }
}

function updateNavigationFromEntry(entry) {
  if (!entry || !entry.view || entry.view.webContents.isDestroyed()) return;
  const contents = entry.view.webContents;
  const url = contents.getURL();
  const hasPage = Boolean(url && url !== 'about:blank');
  const loading = !entry.crashed && (!hasPage || contents.isLoadingMainFrame());
  updateNavigationState({
    appId: entry.app.id,
    status: entry.crashed ? 'error' : loading ? 'loading' : 'ready',
    message: entry.crashed
      ? entry.errorMessage || 'Không tải được trang.'
      : loading ? 'Đang kết nối…' : 'Sẵn sàng',
    loading,
    canGoBack: contents.navigationHistory.canGoBack(),
    canGoForward: contents.navigationHistory.canGoForward(),
    zoomPercent: Math.round(contents.getZoomFactor() * 100),
  });
}

function preloadRecentApps() {
  if (!mainWindow || isQuitting) return;
  const recent = Array.isArray(preferences.recentAppIds) ? preferences.recentAppIds : [];
  for (const id of recent) {
    if (viewEntries.size >= getMaxLiveApps(preferences)) break;
    if (id === activeApp?.id || viewEntries.has(id)) continue;
    const item = findApp(id);
    if (item) createAppView(item);
  }
}

function isPaneApp(id) {
  return splitState.enabled
    && (id === splitState.primaryId || id === splitState.secondaryId);
}

function syncViewVisibility() {
  for (const [id, entry] of viewEntries) {
    if (!entry.view.webContents.isDestroyed()) {
      const visible = !overlayOpen && (
        splitState.enabled ? isPaneApp(id) : id === activeApp?.id
      );
      entry.view.setVisible(visible);
    }
  }
}

function showFocusedApp(entry) {
  if (findQuery) {
    stopFind();
    sendToRenderer('ui:close-find');
  }
  activeApp = entry.app;
  webView = entry.view;
  entry.lastUsed = Date.now();
  rememberRecentApp(entry.app.id);
  mainWindow.setTitle(`${entry.app.name} — Gom`);
  if (tray) tray.setToolTip(`${entry.app.name} · Gom`);
  updateNavigationFromEntry(entry);
  sendSplitState();
}

async function enableSplit(secondaryId) {
  if (!activeApp || !webView) throw new Error('Chưa có ứng dụng đang mở.');
  if (secondaryId === activeApp.id) throw new Error('Hãy chọn một ứng dụng khác.');

  const primary = activeApp;
  const secondary = findApp(secondaryId);
  if (!secondary) throw new Error('Không tìm thấy ứng dụng.');

  const primaryEntry = viewEntries.get(primary.id);
  if (!primaryEntry) throw new Error('Không tìm thấy cửa sổ ứng dụng.');
  let secondaryEntry = viewEntries.get(secondary.id);
  if (!secondaryEntry || secondaryEntry.view.webContents.isDestroyed()) {
    if (secondaryEntry) disposeAppView(secondary.id);
    secondaryEntry = createAppView(secondary);
  }

  splitState = {
    enabled: true,
    primaryId: primary.id,
    secondaryId: secondary.id,
    ratio: Math.max(0.2, Math.min(0.8, Number(preferences.splitRatio) || 0.5)),
  };
  webView = primaryEntry.view;
  activeApp = primary;
  const recent = [primary.id, secondary.id, ...(preferences.recentAppIds || [])]
    .filter((item, index, list) => list.indexOf(item) === index)
    .slice(0, getMaxLiveApps(preferences));
  preferences = { ...preferences, recentAppIds: recent };
  savePreferences();
  syncViewVisibility();
  layoutWebView();
  updateNavigationFromEntry(primaryEntry);
  sendSplitState();
  primaryEntry.view.webContents.focus();
  evictInactiveViews();
}

function disableSplit() {
  if (!splitState.enabled) return;
  splitState = { ...splitState, enabled: false, primaryId: null, secondaryId: null };
  syncViewVisibility();
  layoutWebView();
  sendSplitState();
  if (webView && !webView.webContents.isDestroyed()) webView.webContents.focus();
}

function setSplitRatio(value, persist = false) {
  const ratio = Math.max(0.2, Math.min(0.8, Number(value)));
  if (!Number.isFinite(ratio) || !splitState.enabled) return;
  splitState = { ...splitState, ratio };
  preferences = { ...preferences, splitRatio: ratio };
  layoutWebView();
  sendSplitState();
  if (persist) savePreferences();
}

function isTrustedSender(event) {
  return Boolean(
    mainWindow
    && !mainWindow.isDestroyed()
    && event.sender === mainWindow.webContents
    && event.senderFrame === event.sender.mainFrame,
  );
}

function registerIpc() {
  const handle = (channel, handler) => {
    ipcMain.handle(channel, async (event, ...args) => {
      if (!isTrustedSender(event)) throw new Error('IPC không được phép.');
      return handler(...args);
    });
  };

  handle('apps:list', refreshApps);
  handle('nav:get-state', () => navigationState);
  handle('app:context-menu', (id) => showAppContextMenu(id));
  handle('ui:set-overlay', (open) => {
    overlayOpen = Boolean(open);
    syncViewVisibility();
    if (overlayOpen) {
      mainWindow.webContents.focus();
    } else if (webView && !webView.webContents.isDestroyed()) {
      webView.webContents.focus();
    }
    return true;
  });
  handle('split:get-state', () => ({ ...splitState }));
  handle('split:enable', (secondaryId) => enableSplit(secondaryId));
  handle('split:disable', () => disableSplit());
  handle('split:set-ratio', (ratio, persist) => setSplitRatio(ratio, Boolean(persist)));
  handle('window:get-state', () => ({ maximized: mainWindow.isMaximized() }));
  handle('window:minimize', () => mainWindow.minimize());
  handle('window:toggle-maximize', () => {
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  handle('window:close', () => mainWindow.close());
  handle('apps:add', async (input) => {
    const nextApp = createCustomApp(input || {});
    const customApps = await loadCustomAppsRaw();
    const validCustomApps = customApps.filter(isValidCustomApp);
    if (validCustomApps.length >= MAX_CUSTOM_APPS) {
      throw new Error(`Tối đa ${MAX_CUSTOM_APPS} app tùy chỉnh.`);
    }
    if (apps.some((item) => item.url === nextApp.url)) {
      throw new Error('App này đã có trong danh sách.');
    }
    await store.write('custom-apps.json', [...customApps, nextApp]);
    await refreshApps();
    return nextApp;
  });
  handle('apps:remove', (id) => removeCustomApp(id));
  handle('apps:add-account', (id) => addAccount(id));
  handle('apps:remove-account', (id, deleteData) => removeAccount(id, Boolean(deleteData)));
  handle('apps:reorder', async (ids) => {
    if (!Array.isArray(ids)) throw new Error('Thứ tự app không hợp lệ.');
    const known = new Set(apps.map((item) => item.id));
    const nextOrder = [];
    for (const id of ids) {
      if (typeof id !== 'string' || !known.has(id) || nextOrder.includes(id)) continue;
      nextOrder.push(id);
    }
    for (const app of apps) {
      if (!nextOrder.includes(app.id)) nextOrder.push(app.id);
    }
    preferences = normalizePreferences({ ...preferences, appOrder: nextOrder });
    savePreferences();
    await refreshApps();
    return apps;
  });
  handle('nav:switch', (id) => switchApp(id));
  handle('nav:reload', () => {
    const entry = activeApp ? viewEntries.get(activeApp.id) : null;
    if (entry) {
      clearTimeout(entry.retryTimer);
      entry.retryTimer = null;
      entry.retryCount = 0;
      entry.crashed = false;
    }
    if (activeApp && webView && !webView.webContents.isDestroyed()) {
      webView.webContents.reload();
      webView.webContents.focus();
    }
  });
  handle('nav:hard-reload', () => {
    if (!webView || webView.webContents.isDestroyed()) return false;
    const entry = activeApp ? viewEntries.get(activeApp.id) : null;
    if (entry) {
      clearTimeout(entry.retryTimer);
      entry.retryTimer = null;
      entry.retryCount = 0;
      entry.crashed = false;
    }
    webView.webContents.reloadIgnoringCache();
    webView.webContents.focus();
    return true;
  });
  handle('nav:reload-all', () => {
    reloadAllViews();
    return true;
  });
  handle('net:online', () => {
    reloadFailedViews();
    return true;
  });
  handle('apps:get-unread', () => unreadPayload());
  handle('find:start', (text) => startFind(text));
  handle('find:next', (forward) => nextFind(forward));
  handle('find:stop', () => {
    stopFind();
    return true;
  });
  handle('settings:get', () => settingsPayload());
  handle('settings:update', (patch) => updateSettings(patch));
  handle('settings:backup', async () => {
    const destination = await backupConfig(app.getPath('userData'), 'manual');
    return { path: destination };
  });
  handle('settings:export', () => exportConfig());
  handle('settings:import', () => importConfig());
  handle('settings:open-data-folder', () => shell.openPath(app.getPath('userData')));
  handle('updates:get-status', () => updateStatus);
  handle('updates:check', () => checkForUpdates());
  handle('updates:install', () => installUpdate());
  handle('updates:open', (url) => {
    if (typeof url !== 'string' || !/^https:\/\//i.test(url)) return false;
    void shell.openExternal(url);
    return true;
  });
  handle('downloads:list', () => downloadRecords);
  handle('downloads:cancel', (id) => {
    const item = downloadItems.get(id);
    if (!item) return false;
    try {
      item.cancel();
      return true;
    } catch {
      return false;
    }
  });
  handle('downloads:open', async (id) => {
    const record = downloadRecords.find((item) => item.id === id);
    if (!record?.path) return 'Chưa có tệp để mở.';
    return shell.openPath(record.path);
  });
  handle('downloads:show', (id) => {
    const record = downloadRecords.find((item) => item.id === id);
    if (!record?.path) return false;
    shell.showItemInFolder(record.path);
    return true;
  });
  handle('downloads:clear', () => {
    downloadRecords = downloadRecords.filter((item) => item.state === 'progressing');
    sendDownloads();
    return downloadRecords;
  });
  handle('nav:focus', () => {
    if (webView && !webView.webContents.isDestroyed()) webView.webContents.focus();
  });
  handle('nav:back', () => {
    if (webView?.webContents.navigationHistory.canGoBack()) webView.webContents.goBack();
  });
  handle('nav:forward', () => {
    if (webView?.webContents.navigationHistory.canGoForward()) webView.webContents.goForward();
  });
  handle('app:open-external', async () => {
    if (!webView) return false;
    const url = webView.webContents.getURL();
    if (!/^https:\/\//i.test(url)) return false;
    await shell.openExternal(url);
    return true;
  });
  handle('nav:zoom-in', () => changeZoom(0.25));
  handle('nav:zoom-out', () => changeZoom(-0.25));
  handle('nav:zoom-reset', () => {
    if (webView && !webView.webContents.isDestroyed()) {
      changeZoom(-webView.webContents.getZoomLevel());
    }
  });

  ipcMain.on('web-notification:show', showWebNotification);
  ipcMain.on('web-notification:close', closeWebNotification);
}

async function switchApp(id) {
  const selected = findApp(id);
  if (!selected) throw new Error('Không tìm thấy app.');
  if (activeApp && activeApp.id !== selected.id) {
    if (findQuery) stopFind();
    sendToRenderer('ui:close-find');
  }

  let entry = viewEntries.get(selected.id);
  if (!entry || entry.view.webContents.isDestroyed()) {
    if (entry) disposeAppView(selected.id);
    entry = createAppView(selected);
  }

  if (splitState.enabled) {
    if (selected.id === splitState.primaryId || selected.id === splitState.secondaryId) {
      showFocusedApp(entry);
    } else {
      if (activeApp?.id === splitState.secondaryId) {
        splitState = { ...splitState, secondaryId: selected.id };
      } else {
        splitState = { ...splitState, primaryId: selected.id };
      }
      showFocusedApp(entry);
    }
  } else {
    showFocusedApp(entry);
  }

  entry.view.webContents.setZoomLevel(getZoomForApp(preferences, selected.id));
  applyMuteForEntry(entry);
  syncViewVisibility();
  layoutWebView();
  updateNavigationFromEntry(entry);
  entry.view.webContents.focus();
  evictInactiveViews();
  return selected;
}

function changeZoom(delta) {
  if (!webView || webView.webContents.isDestroyed()) return;
  const nextLevel = Math.max(-2.5, Math.min(3, webView.webContents.getZoomLevel() + delta));
  webView.webContents.setZoomLevel(nextLevel);
  setAppZoom(activeApp?.id, nextLevel);
  updateNavigationState({ zoomPercent: Math.round(webView.webContents.getZoomFactor() * 100) });
}

function layoutWebView() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const [windowWidth, height] = mainWindow.getContentSize();
  const contentWidth = Math.max(1, windowWidth - RAIL_WIDTH);
  const contentHeight = Math.max(1, height - TITLEBAR_HEIGHT);
  const activeEntry = viewEntries.get(activeApp?.id);

  const primaryEntry = splitState.enabled ? viewEntries.get(splitState.primaryId) : null;
  const secondaryEntry = splitState.enabled ? viewEntries.get(splitState.secondaryId) : null;

  if (splitState.enabled && primaryEntry && secondaryEntry) {
    const splitX = Math.round(contentWidth * splitState.ratio);
    const leftWidth = Math.max(1, splitX - Math.floor(SPLIT_GAP / 2));
    const rightX = Math.min(contentWidth - 1, splitX + Math.ceil(SPLIT_GAP / 2));
    primaryEntry.view.setBounds({
      x: RAIL_WIDTH,
      y: TITLEBAR_HEIGHT,
      width: leftWidth,
      height: contentHeight,
    });
    secondaryEntry.view.setBounds({
      x: RAIL_WIDTH + rightX,
      y: TITLEBAR_HEIGHT,
      width: Math.max(1, contentWidth - rightX),
      height: contentHeight,
    });
    return;
  }

  if (activeEntry) {
    activeEntry.view.setBounds({
      x: RAIL_WIDTH,
      y: TITLEBAR_HEIGHT,
      width: contentWidth,
      height: contentHeight,
    });
  }
}

async function removeCustomApp(id) {
  if (typeof id !== 'string' || !id.startsWith('custom-')) return false;
  const customApps = await loadCustomAppsRaw();
  const nextApps = customApps.filter((item) => item?.id !== id);
  if (nextApps.length === customApps.length) return false;

  const related = apps.filter((app) => app.appId === id);
  const relatedIds = related.map((app) => app.id);
  const wasActive = relatedIds.includes(activeApp?.id);
  await backupConfig(app.getPath('userData'), 'pre-remove-app');

  const rawInstances = await loadInstancesRaw();
  const nextInstances = rawInstances.filter((item) => item?.appId !== id);
  if (nextInstances.length !== rawInstances.length) {
    await store.write('instances.json', nextInstances);
  }
  await store.write('custom-apps.json', nextApps);

  for (const appId of relatedIds) {
    if (isPaneApp(appId)) disableSplit();
    if (viewEntries.has(appId)) disposeAppView(appId);
  }

  preferences = normalizePreferences({
    ...preferences,
    recentAppIds: preferences.recentAppIds.filter((item) => !relatedIds.includes(item)),
    appOrder: preferences.appOrder.filter((item) => !relatedIds.includes(item)),
    pinned: preferences.pinned.filter((item) => !relatedIds.includes(item)),
  });
  savePreferences();
  await refreshApps();
  if (wasActive || !activeApp) await switchApp('zalo');
  return true;
}

function togglePinnedApp(id) {
  const pinned = preferences.pinned.includes(id)
    ? preferences.pinned.filter((item) => item !== id)
    : [id, ...preferences.pinned.filter((item) => item !== id)];
  preferences = normalizePreferences({ ...preferences, pinned });
  savePreferences();
  void refreshApps().catch((error) => {
    console.warn('Không cập nhật được thứ tự app:', error.message);
  });
}

async function addAccount(baseId) {
  const base = findBaseApp(baseId);
  if (!base) throw new Error('Không tìm thấy app gốc.');
  const rawInstances = await loadInstancesRaw();
  const validInstances = normalizeInstances(rawInstances);
  if (validInstances.length >= MAX_ACCOUNTS) {
    throw new Error(`Tối đa ${MAX_ACCOUNTS} tài khoản.`);
  }
  const instance = createInstance(base, validInstances);
  await store.write('instances.json', [...rawInstances, instance]);
  await refreshApps();
  const resolved = findApp(instance.id);
  if (!resolved) throw new Error('Không tạo được tài khoản.');
  await switchApp(resolved.id);
  return resolved;
}

async function removeAccount(id, deleteData) {
  const selected = findApp(id);
  if (!selected?.instance) return false;
  const rawInstances = await loadInstancesRaw();
  const nextInstances = rawInstances.filter((item) => item?.id !== id);
  if (nextInstances.length === rawInstances.length) return false;

  const wasActive = activeApp?.id === id;
  const partition = viewEntries.get(id)?.partition || selected.partition;
  if (deleteData) {
    await backupConfig(app.getPath('userData'), 'pre-remove-account');
  }
  if (isPaneApp(id)) disableSplit();
  if (viewEntries.has(id)) disposeAppView(id);

  if (deleteData && partition) {
    try {
      await session.fromPartition(partition).clearStorageData();
    } catch (error) {
      console.warn('Không xóa được dữ liệu tài khoản:', error.message);
    }
  }

  await store.write('instances.json', nextInstances);
  preferences = normalizePreferences({
    ...preferences,
    recentAppIds: preferences.recentAppIds.filter((item) => item !== id),
    appOrder: preferences.appOrder.filter((item) => item !== id),
    pinned: preferences.pinned.filter((item) => item !== id),
  });
  savePreferences();
  await refreshApps();

  if (wasActive || !activeApp) {
    const fallback = findApp(selected.appId) || BUILTIN_APPS[0];
    await switchApp(fallback.id);
  }
  return true;
}

async function exportConfig() {
  const customApps = await loadCustomAppsRaw();
  const bundle = {
    app: 'gom',
    format: 1,
    exportedAt: new Date().toISOString(),
    preferences,
    customApps,
    instances: await loadInstancesRaw(),
    permissions: permissionEntries,
  };
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Xuất cấu hình Gom',
    defaultPath: path.join(app.getPath('documents'), 'gom-config.json'),
    filters: [{ name: 'JSON', extensions: ['json'] }],
  });
  if (result.canceled || !result.filePath) return { canceled: true };
  await fs.promises.writeFile(
    result.filePath,
    `${JSON.stringify(bundle, null, 2)}\n`,
    'utf8',
  );
  return { path: result.filePath };
}

async function importConfig() {
  const picked = await dialog.showOpenDialog(mainWindow, {
    title: 'Nhập cấu hình Gom',
    properties: ['openFile'],
    filters: [{ name: 'JSON', extensions: ['json'] }],
  });
  if (picked.canceled || !picked.filePaths[0]) return { canceled: true };

  const file = picked.filePaths[0];
  let bundle;
  try {
    bundle = JSON.parse(await fs.promises.readFile(file, 'utf8'));
  } catch {
    throw new Error('File cấu hình không phải JSON hợp lệ.');
  }
  if (!bundle || typeof bundle !== 'object' || bundle.app !== 'gom') {
    throw new Error('File cấu hình không phải của Gom.');
  }

  const customApps = Array.isArray(bundle.customApps)
    ? bundle.customApps.filter(isValidCustomApp).slice(0, MAX_CUSTOM_APPS)
    : [];
  const baseIds = new Set([
    ...BUILTIN_APPS.map((app) => app.id),
    ...customApps.map((app) => app.id),
  ]);
  const importedInstances = Array.isArray(bundle.instances)
    ? normalizeInstances(bundle.instances).filter((instance) => baseIds.has(instance.appId))
    : normalizeInstances(await loadInstancesRaw()).filter((instance) => baseIds.has(instance.appId));
  const nextPreferences = normalizePreferences(bundle.preferences || {});
  const permissions = Array.isArray(bundle.permissions)
    ? [...new Set(bundle.permissions.filter((item) => typeof item === 'string'))]
    : [];

  const confirmation = await dialog.showMessageBox(mainWindow, {
    type: 'warning',
    title: 'Nhập cấu hình',
    message: 'Thay thế cấu hình hiện tại bằng file này?',
    detail: `${customApps.length} app tùy chỉnh, ${importedInstances.length} tài khoản, `
      + `${permissions.length} quyền đã cấp.\n`
      + 'Cookie và phiên đăng nhập hiện tại không bị xóa. Gom sẽ tải lại các app.',
    buttons: ['Hủy', 'Nhập'],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  });
  if (confirmation.response !== 1) return { canceled: true };

  const backup = await backupConfig(app.getPath('userData'), 'pre-import');
  try {
    await store.write('preferences.json', nextPreferences);
    await store.write('custom-apps.json', customApps);
    await store.write('instances.json', importedInstances);
    await store.write('permissions.json', permissions);
  } catch (error) {
    if (backup) {
      try {
        await restoreConfig(app.getPath('userData'), backup);
      } catch {
        // Keep the original error and backup path for the caller.
      }
    }
    throw new Error(`Không nhập được cấu hình: ${error.message}`);
  }

  preferences = nextPreferences;
  permissionEntries = permissions;
  grantedPermissions = new Set(permissions.filter((item) => (
    /^https:\/\/[^|]+\|(media|notifications|geolocation)$/.test(item)
  )));

  for (const id of [...viewEntries.keys()]) disposeAppView(id);
  splitState = {
    enabled: false,
    primaryId: null,
    secondaryId: null,
    ratio: preferences.splitRatio,
  };
  await refreshApps();
  applyDndAndMute();
  await applyAutostart(preferences.autostart).catch((error) => {
    console.warn('Không đồng bộ được autostart sau khi nhập:', error.message);
  });
  if (!applyGlobalShortcut(preferences.globalShortcut, preferences.globalShortcutEnabled)) {
    console.warn('Không đăng ký lại được phím tắt sau khi nhập.');
  }
  sendToRenderer('settings:changed', settingsPayload());
  sendToRenderer('split:state', { ...splitState });
  const initialApp = findApp(preferences.lastAppId) || BUILTIN_APPS[0];
  await switchApp(initialApp.id);
  return {
    path: file,
    backup,
    customApps: customApps.length,
    instances: importedInstances.length,
  };
}

async function clearAppSession(id) {
  const selected = findApp(id);
  if (!selected) return false;
  let origin;
  try {
    origin = new URL(selected.url).origin;
  } catch {
    return false;
  }

  const confirmation = await dialog.showMessageBox(mainWindow, {
    type: 'warning',
    title: 'Xóa dữ liệu trang',
    message: `Xóa dữ liệu trang của "${selected.name}"?`,
    detail: `Chỉ dữ liệu của ${origin} bị xóa. Bạn sẽ đăng xuất khỏi app này; app khác không bị ảnh hưởng.\n`
      + 'Nếu app đăng nhập qua tên miền khác, có thể cần đăng xuất thủ công.',
    buttons: ['Hủy', 'Xóa dữ liệu'],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  });
  if (confirmation.response !== 1) return false;

  const wasActive = activeApp?.id === id;
  const partition = viewEntries.get(id)?.partition || APP_PARTITION;
  if (isPaneApp(id)) disableSplit();
  if (viewEntries.has(id)) disposeAppView(id);
  await session.fromPartition(partition).clearStorageData({ origin });
  if (wasActive || !activeApp) await switchApp(id);
  return true;
}

async function showAppContextMenu(id) {
  const selected = findApp(id);
  if (!selected) return;
  const template = [
    {
      label: `Mở ${selected.name}`,
      click: () => {
        void switchApp(selected.id);
      },
    },
    { type: 'separator' },
    {
      label: 'Tắt tiếng',
      type: 'checkbox',
      checked: Boolean(getAppSettings(preferences, selected.id).muted),
      click: (item) => setAppMuted(selected.id, item.checked),
    },
  ];

  if (preferences.dnd) {
    template.push({
      label: 'Đang bật DND toàn cục',
      enabled: false,
    });
  }

  template.push({
    label: preferences.pinned.includes(selected.id) ? 'Bỏ ghim khỏi đầu' : 'Ghim lên đầu',
    click: () => togglePinnedApp(selected.id),
  }, {
    label: 'Thêm tài khoản…',
    click: () => {
      void addAccount(selected.instance ? selected.appId : selected.id).catch((error) => {
        dialog.showErrorBox('Không thêm được tài khoản', error.message);
      });
    },
  }, {
    type: 'separator',
  }, {
    label: 'Xóa dữ liệu trang…',
    click: () => {
      void clearAppSession(selected.id);
    },
  });

  if (selected.instance) {
    template.push(
      { type: 'separator' },
      {
        label: 'Xóa tài khoản…',
        click: async () => {
          const result = await dialog.showMessageBox(mainWindow, {
            type: 'warning',
            title: 'Xóa tài khoản',
            message: `Xóa tài khoản "${selected.name}" khỏi Gom?`,
            detail: 'App gốc không bị ảnh hưởng. Bạn có thể giữ dữ liệu phiên '
              + 'hoặc xóa luôn cookie/storage của tài khoản này.',
            buttons: ['Hủy', 'Xóa, giữ dữ liệu', 'Xóa cả dữ liệu'],
            defaultId: 0,
            cancelId: 0,
            noLink: true,
          });
          if (result.response === 1) await removeAccount(selected.id, false);
          else if (result.response === 2) await removeAccount(selected.id, true);
        },
      },
    );
  }

  if (selected.custom && !selected.instance) {
    template.push(
      { type: 'separator' },
      {
        label: 'Xóa ứng dụng…',
        click: async () => {
          const result = await dialog.showMessageBox(mainWindow, {
            type: 'warning',
            title: 'Xóa ứng dụng',
            message: `Xóa "${selected.name}" khỏi thanh ứng dụng?`,
            detail: 'Cookie và dữ liệu đăng nhập của trang web vẫn được giữ lại.',
            buttons: ['Hủy', 'Xóa'],
            defaultId: 0,
            cancelId: 0,
            noLink: true,
          });
          if (result.response === 1) await removeCustomApp(selected.id);
        },
      },
    );
  }

  Menu.buildFromTemplate(template).popup({ window: mainWindow });
}

function openExternalUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    if (url.protocol === 'https:' || url.protocol === 'http:' || url.protocol === 'mailto:') {
      void shell.openExternal(url.toString());
    }
  } catch {
    // Ignore malformed links.
  }
}

function notificationLog(...args) {
  if (DEBUG_NOTIFY) console.log('[notify]', ...args);
}

function findEntryByWebContents(contents) {
  for (const entry of viewEntries.values()) {
    if (entry.view.webContents === contents) return entry;
  }
  return null;
}

function closeNotificationRecord(key) {
  const record = webNotifications.get(key);
  if (!record) return;
  webNotifications.delete(key);
  if (record.tagKey && notificationTags.get(record.tagKey) === record) {
    notificationTags.delete(record.tagKey);
  }
  try {
    record.notification.close();
  } catch {
    // The OS may already have closed it.
  }
}

function closeNotificationsForEntry(entry) {
  for (const [key, record] of webNotifications) {
    if (record.entry === entry) closeNotificationRecord(key);
  }
}

function closeAllNotifications() {
  for (const key of [...webNotifications.keys()]) closeNotificationRecord(key);
}

function showWebNotification(event, payload) {
  if (!payload || typeof payload !== 'object') return;
  const entry = findEntryByWebContents(event.sender);
  if (!entry) return;

  if (preferences.dnd || isAppMuted(preferences, entry.app.id)) {
    notificationLog('suppressed', entry.app.id);
    return;
  }

  const id = Number(payload.id);
  if (!Number.isInteger(id) || id <= 0) return;
  const key = `${event.sender.id}:${id}`;
  if (webNotifications.has(key)) return;

  const title = String(payload.title || entry.app.name).slice(0, 200);
  const body = String(payload.body || '').slice(0, 2000);
  const tag = String(payload.tag || '').slice(0, 200);
  const tagKey = tag ? `${entry.app.id}|${tag}` : '';
  if (tagKey && notificationTags.has(tagKey)) {
    closeNotificationRecord(notificationTags.get(tagKey).key);
  }

  if (!Notification.isSupported()) return;

  const notification = new Notification({
    title,
    body,
    silent: Boolean(payload.silent),
    icon: getAppIconPath(),
    timeoutType: 'default',
  });
  const record = { key, entry, notification, tagKey, id };
  webNotifications.set(key, record);
  if (tagKey) notificationTags.set(tagKey, record);

  notification.on('click', () => {
    notificationLog('click', entry.app.id, id);
    showExistingWindow();
    void switchApp(entry.app.id).catch((error) => {
      console.warn('Không mở được app từ thông báo:', error.message);
    });
    if (!entry.view.webContents.isDestroyed()) {
      entry.view.webContents.send('gom-notification-click', id);
    }
  });
  notification.on('close', () => {
    webNotifications.delete(key);
    if (tagKey && notificationTags.get(tagKey) === record) notificationTags.delete(tagKey);
  });
  notification.on('failed', (_event, error) => {
    notificationLog('failed', error);
    webNotifications.delete(key);
    if (tagKey && notificationTags.get(tagKey) === record) notificationTags.delete(tagKey);
  });
  notification.show();
  notificationLog('shown', entry.app.id, title, body);

  if (!unreadByApp.has(entry.app.id)) {
    unreadByApp.set(entry.app.id, 1);
    updateTrayStatus();
    sendToRenderer('apps:unread', unreadPayload());
  }
}

function closeWebNotification(event, id) {
  const entry = findEntryByWebContents(event.sender);
  if (!entry) return;
  const numericId = Number(id);
  if (!Number.isInteger(numericId)) return;
  closeNotificationRecord(`${event.sender.id}:${numericId}`);
}

function permissionLabel(permission, details) {
  if (permission === 'media') {
    const types = details?.mediaTypes || [];
    if (types.includes('camera') && types.includes('microphone')) return 'microphone và camera';
    if (types.includes('camera')) return 'camera';
    return 'microphone';
  }
  if (permission === 'geolocation') return 'vị trí';
  return permission;
}

function configureSession(sessionObject) {
  if (!sessionObject || configuredSessions.has(sessionObject)) return sessionObject;
  configuredSessions.add(sessionObject);
  const defaultUserAgent = sessionObject.getUserAgent();
  sessionObject.setUserAgent(defaultUserAgent
    .replace(/\sElectron\/[\d.]+/g, '')
    .replace(/\s(?:SocialDock|social-dock|Gom|gom)\/[\d.]+/g, ''));
  setupPermissions(sessionObject);
  setupDownloads(sessionObject);
  return sessionObject;
}

function setupPermissions(sessionObject) {
  sessionObject.setPermissionCheckHandler((_contents, permission, requestingOrigin) => {
    if (permission === 'notifications' && preferences.dnd) return false;
    if (AUTOMATIC_PERMISSIONS.has(permission)) return true;
    if (!ASK_PERMISSIONS.has(permission)) return false;
    return grantedPermissions.has(`${requestingOrigin}|${permission}`);
  });

  sessionObject.setPermissionRequestHandler(async (contents, permission, callback, details) => {
    if (permission === 'notifications' && preferences.dnd) {
      callback(false);
      return;
    }
    if (AUTOMATIC_PERMISSIONS.has(permission)) {
      callback(true);
      return;
    }
    if (!ASK_PERMISSIONS.has(permission)) {
      callback(false);
      return;
    }

    let origin;
    try {
      origin = new URL(details?.requestingOrigin || details?.origin || contents.getURL()).origin;
      if (origin !== new URL(contents.getURL()).origin) {
        callback(false);
        return;
      }
    } catch {
      callback(false);
      return;
    }

    const key = `${origin}|${permission}`;
    if (grantedPermissions.has(key)) {
      callback(true);
      return;
    }

    try {
      const host = new URL(origin).hostname.replace(/^www\./, '');
      const result = await dialog.showMessageBox(mainWindow, {
        type: 'question',
        title: 'Yêu cầu quyền truy cập',
        message: `${host} muốn dùng ${permissionLabel(permission, details)}.`,
        detail: origin,
        buttons: ['Từ chối', 'Cho phép'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      });
      if (result.response === 1) {
        grantedPermissions.add(key);
        if (!permissionEntries.includes(key)) permissionEntries.push(key);
        void store.write('permissions.json', permissionEntries).catch(() => {});
        callback(true);
      } else {
        callback(false);
      }
    } catch {
      callback(false);
    }
  });
}

function sendDownloads() {
  sendToRenderer('downloads:changed', downloadRecords);
}

function setupDownloads(sessionObject) {
  sessionObject.on('will-download', (_event, item) => {
    const filename = path.basename(item.getFilename()) || 'download';
    const id = `download-${++downloadCounter}`;
    const record = {
      id,
      filename,
      state: 'progressing',
      percent: null,
      receivedBytes: 0,
      totalBytes: item.getTotalBytes(),
      path: '',
      startedAt: Date.now(),
    };
    downloadRecords.unshift(record);
    downloadRecords = downloadRecords.slice(0, 30);
    downloadItems.set(id, item);
    sendDownloads();

    item.setSaveDialogOptions({
      title: 'Lưu tệp tải xuống',
      defaultPath: path.join(app.getPath('downloads'), filename),
      message: filename,
    });

    item.on('updated', (_event, state) => {
      const totalBytes = item.getTotalBytes();
      const receivedBytes = item.getReceivedBytes();
      const percent = totalBytes > 0
        ? Math.min(100, Math.round((receivedBytes / totalBytes) * 100))
        : null;
      record.state = state;
      record.receivedBytes = receivedBytes;
      record.totalBytes = totalBytes;
      record.percent = percent;
      record.path = item.getSavePath() || record.path;
      sendToRenderer('download:state', { id, state, filename, percent });
      if (state === 'progressing' && percent !== null && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.setProgressBar(percent / 100);
      }
      const now = Date.now();
      if (state !== 'progressing' || now - lastDownloadEmit >= 200) {
        lastDownloadEmit = now;
        sendDownloads();
      }
    });
    item.on('done', (_event, state) => {
      record.state = state;
      record.percent = state === 'completed' ? 100 : null;
      record.path = item.getSavePath() || record.path;
      downloadItems.delete(id);
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setProgressBar(-1);
      sendToRenderer('download:state', {
        id,
        state,
        filename,
        percent: state === 'completed' ? 100 : null,
      });
      sendDownloads();
    });
  });
}

function setupContextMenu(entry) {
  entry.view.webContents.on('context-menu', (_event, params) => {
    const template = [
      { role: 'undo' },
      { role: 'redo' },
      { type: 'separator' },
      { role: 'cut' },
      { role: 'copy' },
      { role: 'paste' },
      { role: 'selectAll' },
    ];

    if (/^https?:\/\//i.test(params.linkURL || '')) {
      template.push(
        { type: 'separator' },
        {
          label: 'Mở liên kết trong trình duyệt',
          click: () => openExternalUrl(params.linkURL),
        },
      );
    }
    if (params.mediaType === 'image' && /^https?:\/\//i.test(params.srcURL || '')) {
      template.push({
        label: 'Mở ảnh trong trình duyệt',
        click: () => openExternalUrl(params.srcURL),
      });
    }
    if (!app.isPackaged) {
      template.push({
        type: 'separator',
        label: 'Kiểm tra phần tử',
        click: () => entry.view.webContents.inspectElement(params.x, params.y),
      });
    }

    Menu.buildFromTemplate(template).popup({ window: mainWindow });
  });
}

function isSameOrigin(value, base) {
  try {
    return new URL(value).origin === new URL(base).origin;
  } catch {
    return false;
  }
}

const DEBUG_AUTH = process.env.GOM_DEBUG_AUTH === '1';

function authLog(...args) {
  if (DEBUG_AUTH) console.log('[auth]', ...args);
}

function authWindowOptions(entry) {
  return {
    parent: mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined,
    width: 520,
    height: 680,
    minWidth: 380,
    minHeight: 480,
    autoHideMenuBar: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#141518' : '#f4f4f5',
    webPreferences: {
      partition: entry.partition,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  };
}

function closeAuthWindowsForEntry(entry) {
  for (const [child, owner] of authWindows) {
    if (owner !== entry) continue;
    authWindows.delete(child);
    if (!child.isDestroyed()) child.destroy();
  }
}

function setupAuthWindow(child, entry) {
  if (!child || child.isDestroyed() || authWindows.has(child)) return;
  authWindows.set(child, entry);
  try {
    child.setMenu(null);
  } catch {
    // The platform may not expose a window menu.
  }
  child.setTitle(`${entry.app.name} — Đăng nhập`);

  const currentUrl = child.webContents.getURL();
  let leftApp = Boolean(currentUrl) && !isSameOrigin(currentUrl, entry.app.url);
  let reachedApp = Boolean(currentUrl) && isSameOrigin(currentUrl, entry.app.url);
  authLog('child created', entry.app.id, currentUrl || '(blank)');

  child.webContents.setWindowOpenHandler(({ url }) => {
    authLog('child popup requested', url || '(blank)');
    if (isAuthPopupUrl(url, entry.app.url)) {
      return { action: 'allow', overrideBrowserWindowOptions: authWindowOptions(entry) };
    }
    openExternalUrl(url);
    return { action: 'deny' };
  });

  child.webContents.on('did-start-loading', () => {
    authLog('child loading', child.webContents.getURL() || '(blank)');
  });

  child.webContents.on('did-create-window', (nested) => {
    setupAuthWindow(nested, entry);
  });

  child.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    authLog('child load failed', errorCode, errorDescription, validatedURL, { isMainFrame });
  });

  child.webContents.on('render-process-gone', (_event, details) => {
    authLog('child renderer gone', details.reason);
  });

  child.webContents.on('will-navigate', (event, url) => {
    if (!isSafePopupNavigation(url)) {
      authLog('child navigation blocked', url);
      event.preventDefault();
      openExternalUrl(url);
    }
  });

  child.webContents.on('will-redirect', (event, url) => {
    if (!isSafePopupNavigation(url)) {
      authLog('child redirect blocked', url);
      event.preventDefault();
      openExternalUrl(url);
    }
  });

  child.webContents.on('did-navigate', (_event, url) => {
    authLog('child navigate', url);
    if (isSameOrigin(url, entry.app.url)) reachedApp = true;
    else leftApp = true;
  });

  child.on('closed', () => {
    authLog('child closed', { leftApp, reachedApp, disposed: entry.disposed });
    authWindows.delete(child);
    if (!leftApp || !reachedApp || entry.disposed) return;
    if (entry.view.webContents.isDestroyed()) return;
    authLog('reloading app after auth', entry.app.id);
    entry.view.webContents.reload();
    if (webView === entry.view) entry.view.webContents.focus();
  });
}

function setupNavigation(entry) {
  const contents = entry.view.webContents;
  const isActive = () => webView === entry.view && activeApp?.id === entry.app.id;

  contents.on('did-start-loading', () => {
    entry.crashed = false;
    entry.errorMessage = '';
    if (isActive()) {
      updateNavigationFromEntry(entry);
      sendToRenderer('find:result', { activeMatch: 0, matches: 0 });
    }
  });
  contents.on('did-stop-loading', () => {
    if (isActive() && !contents.isLoadingMainFrame()) updateNavigationFromEntry(entry);
  });
  contents.on('did-finish-load', () => {
    clearTimeout(entry.retryTimer);
    entry.retryTimer = null;
    entry.retryCount = 0;
    if (isActive()) updateNavigationFromEntry(entry);
  });
  contents.on('did-navigate', () => {
    if (isActive()) updateNavigationFromEntry(entry);
  });
  contents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3 || contents.isDestroyed()) return;

    if (entry.retryCount < 2) {
      entry.retryCount += 1;
      entry.errorMessage = `${errorDescription} — đang thử lại (${entry.retryCount}/2)…`;
      clearTimeout(entry.retryTimer);
      entry.retryTimer = setTimeout(() => {
        if (contents.isDestroyed() || entry.disposed) return;
        contents.reload();
      }, 2000 * entry.retryCount);
      if (isActive()) {
        updateNavigationState({
          appId: entry.app.id,
          status: 'loading',
          message: entry.errorMessage,
          loading: true,
        });
      }
      return;
    }

    entry.crashed = true;
    entry.errorMessage = `${errorDescription} (${validatedURL})`;
    if (isActive()) updateNavigationFromEntry(entry);
  });
  contents.on('render-process-gone', (_event, details) => {
    entry.crashed = true;
    entry.errorMessage = `Trình kết xuất dừng: ${details.reason}. Nhấn tải lại để thử lại.`;
    if (isActive()) updateNavigationFromEntry(entry);
  });
  contents.on('page-title-updated', (_event, title) => {
    updateUnreadForEntry(entry, title);
  });
  contents.on('page-favicon-updated', (_event, favicons) => {
    void captureFavicon(entry, favicons);
  });
  contents.on('found-in-page', (_event, result) => {
    if (webView !== entry.view) return;
    sendToRenderer('find:result', {
      activeMatch: result.activeMatchOrdinal || 0,
      matches: result.matches || 0,
    });
  });
  contents.on('focus', () => {
    if (overlayOpen || entry.view.webContents.isDestroyed()) return;
    if (splitState.enabled && !isPaneApp(entry.app.id)) return;
    if (activeApp?.id === entry.app.id) return;
    showFocusedApp(entry);
  });

  contents.setWindowOpenHandler(({ url }) => {
    authLog('popup requested', entry.app.id, url || '(blank)');
    if (isAuthPopupUrl(url, entry.app.url)) {
      authLog('popup allowed inside Gom', url || '(blank)');
      return {
        action: 'allow',
        overrideBrowserWindowOptions: authWindowOptions(entry),
      };
    }
    authLog('popup external', url || '(blank)');
    openExternalUrl(url);
    return { action: 'deny' };
  });
  contents.on('did-create-window', (child) => {
    authLog('did-create-window', child.webContents.getURL() || '(blank)');
    if (mainWindow && (!mainWindow.isVisible() || mainWindow.isMinimized())) {
      showExistingWindow();
    }
    setupAuthWindow(child, entry);
  });
  contents.on('will-navigate', (event, url) => {
    if (!/^https?:\/\//i.test(url)) {
      event.preventDefault();
      openExternalUrl(url);
    }
  });

  contents.on('before-input-event', (event, input) => {
    if (!isActive() || input.type !== 'keyDown') return;
    const modifier = input.control || input.meta;
    const key = input.key.toLowerCase();

    if (key === 'escape' && findQuery) {
      event.preventDefault();
      stopFind();
      sendToRenderer('ui:close-find');
      return;
    }
    if (modifier && !input.alt && /^[1-9]$/.test(key)) {
      event.preventDefault();
      void switchApp(apps[Number(key) - 1]?.id);
      return;
    }
    if (modifier && key === 'tab') {
      event.preventDefault();
      const currentIndex = Math.max(0, apps.findIndex((item) => item.id === activeApp?.id));
      const direction = input.shiftKey ? -1 : 1;
      const nextIndex = (currentIndex + direction + apps.length) % apps.length;
      void switchApp(apps[nextIndex].id);
      return;
    }
    if (modifier && key === 'k') {
      event.preventDefault();
      mainWindow.webContents.focus();
      sendToRenderer('ui:open-switcher');
      return;
    }
    if (modifier && key === 'f') {
      event.preventDefault();
      mainWindow.webContents.focus();
      sendToRenderer('ui:open-find');
      return;
    }
    if (modifier && key === 'j') {
      event.preventDefault();
      mainWindow.webContents.focus();
      sendToRenderer('ui:open-downloads');
      return;
    }
    if (modifier && key === ',') {
      event.preventDefault();
      mainWindow.webContents.focus();
      sendToRenderer('ui:open-settings');
      return;
    }
    if (key === 'f5' || (modifier && !input.alt && key === 'r')) {
      event.preventDefault();
      if (input.shiftKey) contents.reloadIgnoringCache();
      else contents.reload();
      return;
    }
    if (input.alt && key === 'arrowleft' && contents.navigationHistory.canGoBack()) {
      event.preventDefault();
      contents.goBack();
      return;
    }
    if (input.alt && key === 'arrowright' && contents.navigationHistory.canGoForward()) {
      event.preventDefault();
      contents.goForward();
      return;
    }
    if (modifier && (key === '+' || key === '=')) {
      event.preventDefault();
      changeZoom(0.25);
      return;
    }
    if (modifier && key === '-') {
      event.preventDefault();
      changeZoom(-0.25);
      return;
    }
    if (modifier && key === '0') {
      event.preventDefault();
      changeZoom(-contents.getZoomLevel());
    }
  });
}

async function restoreWindowState() {
  const fallback = { width: 1120, height: 740 };
  let saved;
  try {
    saved = await readJsonSafe(
      store,
      app.getPath('userData'),
      'window-state.json',
      fallback,
    );
  } catch {
    saved = fallback;
  }
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) saved = fallback;

  const display = screen.getPrimaryDisplay();
  const maxWidth = Math.max(760, display.workAreaSize.width);
  const maxHeight = Math.max(520, display.workAreaSize.height);
  const width = Math.min(maxWidth, Math.max(760, Number(saved.width) || fallback.width));
  const height = Math.min(maxHeight, Math.max(520, Number(saved.height) || fallback.height));

  let x = Number.isFinite(saved.x) ? saved.x : undefined;
  let y = Number.isFinite(saved.y) ? saved.y : undefined;
  const visible = Number.isFinite(x) && Number.isFinite(y) && screen.getAllDisplays().some((item) => (
    x >= item.workArea.x
    && y >= item.workArea.y
    && x < item.workArea.x + item.workAreaSize.width
    && y < item.workArea.y + item.workAreaSize.height
  ));
  if (!visible) {
    x = undefined;
    y = undefined;
  }

  return { width, height, x, y, maximized: Boolean(saved.maximized) };
}

function saveWindowState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const normalBounds = mainWindow.getNormalBounds();
  const state = {
    ...normalBounds,
    maximized: mainWindow.isMaximized(),
  };
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    const destination = path.join(app.getPath('userData'), 'window-state.json');
    const temporary = `${destination}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
    fs.renameSync(temporary, destination);
  } catch (error) {
    console.warn('Không lưu được kích thước cửa sổ:', error.message);
  }
}

async function createWindow() {
  store = new JsonStore(app.getPath('userData'));

  try {
    const migration = await migrateProfile({
      store,
      userDataDir: app.getPath('userData'),
      appVersion: app.getVersion(),
    });
    if (migration.reason === 'newer-schema') {
      console.warn(
        `Profile schema ${migration.from} mới hơn bản hỗ trợ; bỏ qua migration.`,
      );
    }
  } catch (error) {
    console.error('Không nâng cấp được dữ liệu:', error);
    dialog.showErrorBox(
      'Không nâng cấp được dữ liệu',
      `Gom đã cố giữ nguyên dữ liệu hiện có.\n\n${error.message}`
        + (error.backupPath ? `\n\nBackup: ${error.backupPath}` : ''),
    );
  }

  const savedPreferences = await readJsonSafe(
    store,
    app.getPath('userData'),
    'preferences.json',
    null,
  ).catch(() => null);
  preferences = normalizePreferences(
    savedPreferences && typeof savedPreferences === 'object' && !Array.isArray(savedPreferences)
      ? { ...preferences, ...savedPreferences }
      : preferences,
  );
  splitState = { ...splitState, ratio: preferences.splitRatio };
  await refreshApps();

  const initialApp = findApp(preferences.lastAppId) || BUILTIN_APPS[0];
  const previousRecent = Array.isArray(preferences.recentAppIds) ? preferences.recentAppIds : [];
  preferences.recentAppIds = [initialApp.id, ...previousRecent]
    .filter((item, index, list) => list.indexOf(item) === index)
    .filter((item) => Boolean(findApp(item)))
    .slice(0, getMaxLiveApps(preferences));

  const savedPermissions = await readJsonSafe(
    store,
    app.getPath('userData'),
    'permissions.json',
    [],
  ).catch(() => []);
  permissionEntries = Array.isArray(savedPermissions)
    ? [...new Set(savedPermissions.filter((item) => typeof item === 'string'))]
    : [];
  grantedPermissions = new Set(permissionEntries.filter((item) => (
    /^https:\/\/[^|]+\|(media|notifications|geolocation)$/.test(item)
  )));

  const windowState = await restoreWindowState();
  const { maximized, ...windowBounds } = windowState;
  mainWindow = new BrowserWindow({
    ...windowBounds,
    minWidth: 760,
    minHeight: 520,
    title: 'Gom',
    frame: false,
    icon: getAppIconPath(),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#141518' : '#f4f4f5',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  if (maximized) mainWindow.maximize();

  const rendererUrl = pathToFileURL(path.join(__dirname, 'renderer', 'index.html')).href;
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url !== rendererUrl) event.preventDefault();
  });
  mainWindow.once('ready-to-show', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const startHidden = process.argv.includes('--hidden') || preferences.startHidden;
    if (startHidden && tray) return;
    mainWindow.show();
  });
  mainWindow.on('resize', layoutWebView);
  mainWindow.on('maximize', sendWindowState);
  mainWindow.on('unmaximize', sendWindowState);
  mainWindow.on('show', () => {
    layoutWebView();
    if (!overlayOpen && webView && !webView.webContents.isDestroyed()) {
      webView.webContents.focus();
    }
  });
  mainWindow.on('close', (event) => {
    saveWindowState();
    if (!isQuitting && preferences.closeToTray && tray) {
      event.preventDefault();
      mainWindow.hide();
      showTrayHintOnce();
    }
  });
  mainWindow.on('closed', () => {
    clearTimeout(preloadTimer);
    for (const entry of viewEntries.values()) clearTimeout(entry.retryTimer);
    for (const child of authWindows.keys()) {
      if (!child.isDestroyed()) child.destroy();
    }
    authWindows.clear();
    viewEntries.clear();
    mainWindow = null;
    webView = null;
    activeApp = null;
  });

  configureSession(session.fromPartition(APP_PARTITION));
  registerIpc();
  createTray();
  void applyAutostart(preferences.autostart).catch((error) => {
    console.warn('Không đồng bộ được tự khởi động:', error.message);
  });
  if (!applyGlobalShortcut(preferences.globalShortcut, preferences.globalShortcutEnabled)) {
    console.warn(`Không đăng ký được phím tắt toàn cục: ${preferences.globalShortcut}`);
  }
  powerMonitor.on('resume', reloadFailedViews);

  await mainWindow.webContents.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  await switchApp(initialApp.id);
  preloadTimer = setTimeout(preloadRecentApps, 1500);
}

function showExistingWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', showExistingWindow);
  app.on('before-quit', () => {
    isQuitting = true;
    globalShortcut.unregisterAll();
  });
  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    nativeTheme.themeSource = 'system';
    nativeTheme.on('updated', applyWindowTheme);
    try {
      await createWindow();
    } catch (error) {
      console.error(error);
      dialog.showErrorBox('Không khởi động được Gom', error.stack || error.message);
      app.quit();
    }
  }).catch((error) => {
    console.error(error);
    app.quit();
  });

  app.on('window-all-closed', () => app.quit());
}

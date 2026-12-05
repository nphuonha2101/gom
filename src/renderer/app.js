'use strict';

const byId = (id) => document.getElementById(id);
const api = window.socialDock;
const { createIcon, createUiIcon } = window.GomIcons;

const elements = {
  titlebar: byId('titlebar'),
  appList: byId('app-list'),
  activeIcon: byId('active-icon'),
  activeName: byId('active-name'),
  splitPartner: byId('split-partner'),
  splitPartnerName: byId('split-partner-name'),
  splitButton: byId('split-button'),
  dndButton: byId('dnd-button'),
  settingsButton: byId('settings-button'),
  splitter: byId('splitter'),
  navStatus: byId('nav-status'),
  toast: byId('toast'),
  findBar: byId('find-bar'),
  findIcon: byId('find-icon'),
  findInput: byId('find-input'),
  findCount: byId('find-count'),
  findPrev: byId('find-prev'),
  findNext: byId('find-next'),
  findClose: byId('find-close'),
  back: byId('back-button'),
  forward: byId('forward-button'),
  reload: byId('reload-button'),
  external: byId('external-button'),
  search: byId('search-button'),
  workspace: document.querySelector('.workspace'),
  minimize: byId('minimize-button'),
  maximize: byId('maximize-button'),
  close: byId('close-button'),
  addButton: byId('add-app-button'),
  overlay: byId('overlay'),
  switcherPanel: byId('switcher-panel'),
  switcherSearchIcon: byId('switcher-search-icon'),
  commandInput: byId('command-input'),
  commandList: byId('command-list'),
  commandEmpty: byId('command-empty'),
  addPanel: byId('add-panel'),
  closeAddPanel: byId('close-add-panel'),
  cancelAdd: byId('cancel-add-app'),
  addForm: byId('add-app-form'),
  customName: byId('custom-name'),
  customUrl: byId('custom-url'),
  formError: byId('add-form-error'),
  submitAdd: byId('submit-add-app'),
  emptyState: byId('empty-state'),
  settingsPanel: byId('settings-panel'),
  closeSettings: byId('close-settings'),
  settingAutostart: byId('setting-autostart'),
  settingStartHidden: byId('setting-start-hidden'),
  settingCloseTray: byId('setting-close-tray'),
  settingMaxLive: byId('setting-max-live'),
  settingDnd: byId('setting-dnd'),
  settingShortcutEnabled: byId('setting-shortcut-enabled'),
  settingShortcut: byId('setting-shortcut'),
  settingsShortcutStatus: byId('settings-shortcut-status'),
  settingUpdateRepo: byId('setting-update-repo'),
  checkUpdates: byId('check-updates'),
  installUpdate: byId('install-update'),
  openUpdate: byId('open-update'),
  updateStatus: byId('update-status'),
  settingsDataPath: byId('settings-data-path'),
  settingsVersion: byId('settings-version'),
  backupSettings: byId('backup-settings'),
  exportSettings: byId('export-settings'),
  importSettings: byId('import-settings'),
  openDataFolder: byId('open-data-folder'),
  reloadAll: byId('reload-all'),
  downloadButton: byId('download-button'),
  downloadsPanel: byId('downloads-panel'),
  downloadsList: byId('downloads-list'),
  downloadsEmpty: byId('downloads-empty'),
  closeDownloads: byId('close-downloads'),
  clearDownloads: byId('clear-downloads'),
};

const state = {
  apps: [],
  activeId: null,
  status: 'idle',
  zoomPercent: 100,
  overlayMode: null,
  commandMatches: [],
  commandIndex: 0,
  commandPurpose: 'switch',
  maximized: false,
  initialized: false,
  split: { enabled: false, primaryId: null, secondaryId: null, ratio: 0.5 },
  unread: {},
  settings: { dnd: false, appSettings: {} },
  downloads: [],
  findOpen: false,
  dragAppId: null,
  updateStatus: { state: 'idle', message: '' },
};

let toastTimer = null;
let lastDownloadPercent = null;
let splitFrame = null;
let pendingSplitRatio = null;
let splitDragging = false;
let splitPointerId = null;

function errorMessage(error, fallback) {
  if (!error?.message) return fallback;
  return error.message.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/, '');
}

function putIcon(target, name, initial = '') {
  target.replaceChildren(createIcon(name, initial));
}

function putAppIcon(target, item) {
  if (
    item?.icon === 'custom'
    && typeof item.iconData === 'string'
    && item.iconData.startsWith('data:image/')
  ) {
    const image = document.createElement('img');
    image.className = 'icon app-favicon';
    image.src = item.iconData;
    image.alt = '';
    target.replaceChildren(image);
    return;
  }
  putIcon(target, item?.icon || 'custom', item?.name?.charAt(0).toUpperCase() || '');
}

function putUiIcon(target, name) {
  if (target.dataset.uiIcon === name) return;
  target.dataset.uiIcon = name;
  target.replaceChildren(createUiIcon(name));
}

function showToast(message, duration = 2600) {
  clearTimeout(toastTimer);
  elements.toast.textContent = message;
  elements.toast.hidden = false;
  toastTimer = setTimeout(() => {
    elements.toast.hidden = true;
  }, duration);
}

function appById(id) {
  return state.apps.find((item) => item.id === id);
}

function isAppMuted(id) {
  const appSettings = state.settings.appSettings;
  return Boolean(appSettings && appSettings[id] && appSettings[id].muted);
}

function updateWindowState(maximized) {
  state.maximized = Boolean(maximized);
  putUiIcon(elements.maximize, state.maximized ? 'restore' : 'maximize');
  const label = state.maximized ? 'Khôi phục' : 'Phóng to';
  elements.maximize.setAttribute('aria-label', label);
  elements.maximize.title = label;
}

function applySettings(settings) {
  if (!settings || typeof settings !== 'object') return;
  state.settings = { ...state.settings, ...settings };
  const dnd = Boolean(state.settings.dnd);
  elements.dndButton.setAttribute('aria-pressed', String(dnd));
  const label = dnd ? 'Bật thông báo' : 'Tắt thông báo (DND)';
  elements.dndButton.title = label;
  elements.dndButton.setAttribute('aria-label', label);
  putUiIcon(elements.dndButton, dnd ? 'dnd-active' : 'dnd');
  if (state.initialized) renderRail();
}

function applyUpdateStatus(status) {
  if (!status || typeof status !== 'object') return;
  state.updateStatus = { ...state.updateStatus, ...status };
  elements.updateStatus.textContent = state.updateStatus.message || '';
  elements.updateStatus.dataset.state = state.updateStatus.state || 'idle';
  elements.installUpdate.hidden = state.updateStatus.state !== 'downloaded';
  elements.openUpdate.hidden = state.updateStatus.state !== 'available-manual'
    || !state.updateStatus.url;
}

function populateSettingsForm(settings) {
  elements.settingAutostart.checked = Boolean(settings.autostart);
  elements.settingStartHidden.checked = Boolean(settings.startHidden);
  elements.settingCloseTray.checked = Boolean(settings.closeToTray);
  elements.settingMaxLive.value = String(settings.maxLiveApps || 3);
  elements.settingDnd.checked = Boolean(settings.dnd);
  elements.settingShortcutEnabled.checked = Boolean(settings.globalShortcutEnabled);
  elements.settingShortcut.value = settings.globalShortcut || 'Super+Shift+G';
  elements.settingUpdateRepo.value = settings.updateRepo || '';
  if (!settings.globalShortcutEnabled) {
    elements.settingsShortcutStatus.textContent = 'Phím tắt toàn cục đang tắt.';
  } else if (!settings.globalShortcutActive) {
    elements.settingsShortcutStatus.textContent = 'Chưa đăng ký được trên desktop này. Thử tổ hợp khác, ví dụ Ctrl+Alt+G.';
  } else {
    elements.settingsShortcutStatus.textContent = '';
  }
  elements.settingsVersion.textContent = settings.version || '';
  elements.settingsDataPath.textContent = settings.dataDir ? `Dữ liệu: ${settings.dataDir}` : '';
}

async function saveSettingsPatch(patch, message = '') {
  try {
    const settings = await api.updateSettings(patch);
    applySettings(settings);
    populateSettingsForm(settings);
    if (message) showToast(message);
    return true;
  } catch (error) {
    showToast(errorMessage(error, 'Không lưu được cài đặt.'), 4200);
    try {
      const settings = await api.getSettings();
      applySettings(settings);
      populateSettingsForm(settings);
    } catch {
      // Keep the current form values if the settings cannot be reloaded.
    }
    return false;
  }
}

async function openSettings() {
  if (state.overlayMode === 'settings') {
    elements.settingAutostart.focus();
    return;
  }
  closeFind(false);
  try {
    const settings = await api.getSettings();
    applySettings(settings);
    populateSettingsForm(settings);
    void setOverlayMode('settings');
    requestAnimationFrame(() => elements.closeSettings.focus());
  } catch (error) {
    showToast(errorMessage(error, 'Không mở được cài đặt.'), 3500);
  }
}

async function toggleDnd() {
  const next = !state.settings.dnd;
  await saveSettingsPatch(
    { dnd: next },
    next ? 'Đã tắt thông báo.' : 'Đã bật thông báo.',
  );
}

function openFind() {
  if (state.overlayMode) return;
  elements.findBar.hidden = false;
  state.findOpen = true;
  requestAnimationFrame(() => {
    elements.findInput.focus();
    elements.findInput.select();
  });
  if (elements.findInput.value) {
    api.findStart(elements.findInput.value).catch(() => {});
  }
}

function closeFind(restoreFocus = true) {
  if (!state.findOpen) return;
  state.findOpen = false;
  elements.findBar.hidden = true;
  elements.findInput.value = '';
  elements.findCount.textContent = '';
  api.findStop().catch(() => {});
  if (restoreFocus) api.focusContent();
}

function performFind() {
  const value = elements.findInput.value;
  if (!value) {
    elements.findCount.textContent = '';
    api.findStop().catch(() => {});
    return;
  }
  api.findStart(value).catch(() => {});
}

function findNext(forward) {
  if (!state.findOpen) return;
  api.findNext(forward).catch(() => {});
}

function applyUnread(payload) {
  state.unread = payload && payload.counts && typeof payload.counts === 'object'
    ? payload.counts
    : {};
  renderRail();
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

function downloadStatus(record) {
  if (record.state === 'completed') {
    const size = formatBytes(record.totalBytes);
    return size ? `Đã xong · ${size}` : 'Đã xong';
  }
  if (record.state === 'cancelled') return 'Đã hủy';
  if (record.state === 'interrupted') return 'Bị gián đoạn';
  if (record.percent !== null && Number.isFinite(record.percent)) {
    const size = record.totalBytes > 0
      ? `${formatBytes(record.receivedBytes)} / ${formatBytes(record.totalBytes)}`
      : '';
    return `Đang tải · ${record.percent}%${size ? ` · ${size}` : ''}`;
  }
  return 'Đang tải…';
}

function renderDownloads() {
  const records = Array.isArray(state.downloads) ? state.downloads : [];
  const fragment = document.createDocumentFragment();

  for (const record of records) {
    const row = document.createElement('div');
    row.className = `download-row state-${record.state}`;

    const info = document.createElement('div');
    info.className = 'download-info';
    const name = document.createElement('span');
    name.className = 'download-name';
    name.textContent = record.filename || 'download';
    name.title = record.filename || 'download';
    const meta = document.createElement('span');
    meta.className = 'download-meta';
    meta.textContent = downloadStatus(record);
    info.append(name, meta);
    row.append(info);

    const actions = document.createElement('div');
    actions.className = 'download-actions';

    if (record.state === 'progressing') {
      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'button secondary download-action';
      cancel.textContent = 'Hủy';
      cancel.addEventListener('click', () => {
        api.cancelDownload(record.id).catch((error) => {
          showToast(errorMessage(error, 'Không hủy được tệp.'), 3500);
        });
      });
      actions.append(cancel);
    } else {
      if (record.path && record.state === 'completed') {
        const open = document.createElement('button');
        open.type = 'button';
        open.className = 'button secondary download-action';
        open.textContent = 'Mở';
        open.addEventListener('click', async () => {
          try {
            const error = await api.openDownload(record.id);
            if (error) showToast(error, 4200);
          } catch (error) {
            showToast(errorMessage(error, 'Không mở được tệp.'), 4200);
          }
        });
        actions.append(open);
      }
      if (record.path) {
        const folder = document.createElement('button');
        folder.type = 'button';
        folder.className = 'button secondary download-action';
        folder.textContent = 'Thư mục';
        folder.addEventListener('click', () => {
          api.showDownload(record.id).catch((error) => {
            showToast(errorMessage(error, 'Không mở được thư mục.'), 3500);
          });
        });
        actions.append(folder);
      }
    }

    row.append(actions);
    fragment.append(row);
  }

  elements.downloadsList.replaceChildren(fragment);
  elements.downloadsEmpty.hidden = records.length > 0;
  const active = records.filter((record) => record.state === 'progressing').length;
  if (active > 0) elements.downloadButton.dataset.badge = String(active);
  else delete elements.downloadButton.dataset.badge;
  elements.downloadButton.title = active > 0
    ? `${active} tệp đang tải (Ctrl+J)`
    : 'Tải xuống (Ctrl+J)';
}

function applyDownloads(records) {
  state.downloads = Array.isArray(records) ? records : [];
  renderDownloads();
}

async function openDownloads() {
  if (state.overlayMode === 'downloads') {
    elements.closeDownloads.focus();
    return;
  }
  closeFind(false);
  try {
    applyDownloads(await api.getDownloads());
  } catch {
    // Keep the existing list if the main process cannot return it.
  }
  void setOverlayMode('downloads');
  requestAnimationFrame(() => elements.closeDownloads.focus());
}

function updateSplitVisual() {
  const enabled = state.split.enabled;
  elements.splitButton.setAttribute('aria-pressed', String(enabled));
  putUiIcon(elements.splitButton, enabled ? 'split-active' : 'split');
  elements.splitButton.title = enabled ? 'Thoát chế độ chia đôi' : 'Chia đôi màn hình';
  elements.splitButton.setAttribute('aria-label', elements.splitButton.title);
  elements.splitter.hidden = !enabled;

  if (!enabled) {
    elements.splitPartner.hidden = true;
    return;
  }

  if (!splitDragging && Number.isFinite(state.split.ratio)) {
    elements.workspace.style.setProperty('--split-ratio', String(state.split.ratio));
  }

  const otherId = state.activeId === state.split.primaryId
    ? state.split.secondaryId
    : state.split.primaryId;
  const partner = appById(otherId);
  elements.splitPartner.hidden = !partner;
  elements.splitPartnerName.textContent = partner?.name || '';
  elements.splitPartner.title = partner ? `Đang chia đôi với ${partner.name}` : '';
}

function updateSplitState(split) {
  const wasEnabled = state.split.enabled;
  state.split = { ...state.split, ...split };
  updateSplitVisual();
  if (!wasEnabled && state.split.enabled) {
    showToast('Đã chia đôi · bấm vào một bên rồi chọn app khác để thay', 4200);
  }
}

function renderActiveIdentity(active) {
  elements.activeName.textContent = active?.name || 'Gom';
  putAppIcon(elements.activeIcon, active);
  elements.activeIcon.className = `app-icon active-app-icon tone-${active?.tone ?? 0}`;
}

function updateNavigation(payload) {
  const zoomChanged = state.initialized && payload.zoomPercent !== state.zoomPercent;
  const previousAppId = state.activeId;
  state.activeId = payload.appId;
  state.status = payload.status;
  state.zoomPercent = payload.zoomPercent;
  if (state.findOpen && payload.appId !== previousAppId) closeFind(false);

  const active = appById(payload.appId);
  renderActiveIdentity(active);
  elements.navStatus.dataset.status = payload.status;
  const statusText = payload.message || (payload.status === 'ready' ? 'Sẵn sàng' : 'Đang tải');
  elements.navStatus.title = statusText;
  elements.navStatus.setAttribute('aria-label', statusText);

  elements.back.disabled = !active || !payload.canGoBack;
  elements.forward.disabled = !active || !payload.canGoForward;
  elements.reload.disabled = !active;
  elements.external.disabled = !active;
  elements.emptyState.hidden = Boolean(active);
  document.title = active ? `${active.name} — Gom` : 'Gom';
  renderRail();
  updateSplitVisual();

  if (payload.status === 'error') {
    showToast(payload.message || 'Không tải được trang.', 4500);
  } else if (zoomChanged) {
    showToast(`${payload.zoomPercent}%`, 900);
  }
}

function renderRail() {
  const fragment = document.createDocumentFragment();
  state.apps.forEach((item, index) => {
    const count = state.unread[item.id] || 0;
    const muted = isAppMuted(item.id);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'rail-app';
    const shortcut = index < 9 ? `Ctrl+${index + 1}` : '';
    button.title = `${item.name}${muted ? ' · Đã tắt tiếng' : ''}${count ? ` · ${count} tin chưa đọc` : ''}${shortcut ? ` (${shortcut})` : ''}${item.custom ? ' · Chuột phải để xóa' : ''}`;
    const ariaLabel = [item.name];
    if (muted) ariaLabel.push('đã tắt tiếng');
    if (count) ariaLabel.push(`${count} tin chưa đọc`);
    button.setAttribute('aria-label', ariaLabel.join(', '));
    if (item.id === state.activeId) button.setAttribute('aria-current', 'page');
    button.addEventListener('click', () => activateApp(item.id));
    button.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      api.showAppMenu(item.id).catch((error) => {
        showToast(errorMessage(error, 'Không mở được menu.'), 3500);
      });
    });

    button.draggable = true;
    button.addEventListener('dragstart', (event) => {
      state.dragAppId = item.id;
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', item.id);
      button.classList.add('is-dragging');
    });
    button.addEventListener('dragend', () => {
      state.dragAppId = null;
      button.classList.remove('is-dragging');
      for (const node of elements.appList.querySelectorAll('.is-drop-target')) {
        node.classList.remove('is-drop-target');
      }
    });
    button.addEventListener('dragover', (event) => {
      if (!state.dragAppId || state.dragAppId === item.id) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      button.classList.add('is-drop-target');
    });
    button.addEventListener('dragleave', () => {
      button.classList.remove('is-drop-target');
    });
    button.addEventListener('drop', (event) => {
      event.preventDefault();
      button.classList.remove('is-drop-target');
      const sourceId = state.dragAppId || event.dataTransfer.getData('text/plain');
      if (!sourceId || sourceId === item.id) return;
      const ids = state.apps.map((app) => app.id).filter((id) => id !== sourceId);
      const targetIndex = ids.indexOf(item.id);
      if (targetIndex === -1) return;
      ids.splice(targetIndex, 0, sourceId);
      api.reorderApps(ids).then((items) => {
        state.apps = items;
        renderRail();
        updateSplitVisual();
        if (state.overlayMode === 'command') renderCommands();
      }).catch((error) => {
        showToast(errorMessage(error, 'Không đổi được thứ tự app.'), 3500);
      });
    });

    const icon = document.createElement('span');
    icon.className = `app-icon tone-${item.tone}`;
    icon.setAttribute('aria-hidden', 'true');
    putAppIcon(icon, item);
    button.append(icon);

    if (count > 0) {
      const badge = document.createElement('span');
      badge.className = 'rail-badge';
      badge.textContent = count > 99 ? '99+' : String(count);
      badge.setAttribute('aria-hidden', 'true');
      button.append(badge);
    }

    if (muted) {
      const mute = document.createElement('span');
      mute.className = 'rail-mute';
      mute.setAttribute('aria-hidden', 'true');
      mute.append(createUiIcon('mute'));
      button.append(mute);
    }

    fragment.append(button);
  });
  elements.appList.replaceChildren(fragment);
}

async function activateApp(id) {
  if (!id) return;
  if (state.overlayMode) await closeOverlay(false);
  if (id === state.activeId) {
    api.focusContent();
    return;
  }
  closeFind(false);
  try {
    await api.switchApp(id);
  } catch (error) {
    showToast(errorMessage(error, 'Không mở được ứng dụng.'), 4000);
  }
}

async function setOverlayMode(mode) {
  state.overlayMode = mode;
  elements.overlay.hidden = false;
  elements.switcherPanel.hidden = mode !== 'command';
  elements.addPanel.hidden = mode !== 'add';
  elements.settingsPanel.hidden = mode !== 'settings';
  elements.downloadsPanel.hidden = mode !== 'downloads';
  try {
    await api.setOverlay(true);
  } catch (error) {
    showToast(errorMessage(error, 'Không mở được bảng điều khiển.'), 3500);
  }
}

function openSwitcher(purpose = 'switch') {
  if (state.overlayMode === 'command' && state.commandPurpose === purpose) {
    elements.commandInput.focus();
    elements.commandInput.select();
    return;
  }

  closeFind(false);
  elements.addForm.reset();
  elements.formError.hidden = true;
  elements.commandInput.value = '';
  state.commandPurpose = purpose;
  elements.commandInput.placeholder = purpose === 'split'
    ? 'Chọn ứng dụng thứ hai…'
    : 'Chuyển ứng dụng…';
  const activeIndex = state.apps.findIndex((item) => item.id === state.activeId);
  state.commandIndex = purpose === 'split'
    ? 0
    : Math.max(0, activeIndex);
  renderCommands();
  void setOverlayMode('command');
  requestAnimationFrame(() => {
    elements.commandInput.focus();
    elements.commandInput.select();
  });
}

function openSplitPicker() {
  if (state.split.enabled) {
    api.disableSplit().catch((error) => {
      showToast(errorMessage(error, 'Không thoát được chế độ chia đôi.'), 3500);
    });
    return;
  }
  openSwitcher('split');
}

function renderCommands() {
  const query = elements.commandInput.value.trim().toLocaleLowerCase('vi');
  state.commandMatches = state.apps.filter((item) => {
    if (state.commandPurpose === 'split' && item.id === state.activeId) return false;
    return !query || item.name.toLocaleLowerCase('vi').includes(query);
  });
  if (state.commandIndex >= state.commandMatches.length) {
    state.commandIndex = Math.max(0, state.commandMatches.length - 1);
  }

  const fragment = document.createDocumentFragment();
  state.commandMatches.forEach((item, index) => {
    const globalIndex = state.apps.indexOf(item);
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'command-item';
    row.setAttribute('role', 'option');
    row.setAttribute('aria-selected', index === state.commandIndex ? 'true' : 'false');
    row.addEventListener('click', () => chooseCommand(item.id));

    const icon = document.createElement('span');
    icon.className = `app-icon tone-${item.tone}`;
    icon.setAttribute('aria-hidden', 'true');
    putAppIcon(icon, item);

    const label = document.createElement('span');
    label.className = 'command-name';
    label.textContent = item.name;

    row.append(icon, label);
    if (globalIndex >= 0 && globalIndex < 9) {
      const shortcut = document.createElement('span');
      shortcut.className = 'command-shortcut';
      shortcut.textContent = `Ctrl ${globalIndex + 1}`;
      row.append(shortcut);
    }
    fragment.append(row);
  });

  elements.commandList.replaceChildren(fragment);
  elements.commandEmpty.hidden = state.commandMatches.length > 0;
  const selected = elements.commandList.querySelector('[aria-selected="true"]');
  if (selected) selected.scrollIntoView({ block: 'nearest' });
}

function moveCommandSelection(direction) {
  if (!state.commandMatches.length) return;
  state.commandIndex = (
    state.commandIndex + direction + state.commandMatches.length
  ) % state.commandMatches.length;
  renderCommands();
}

async function chooseCommand(id) {
  if (state.commandPurpose === 'split') {
    await closeOverlay(false);
    try {
      await api.enableSplit(id);
    } catch (error) {
      showToast(errorMessage(error, 'Không mở được chế độ chia đôi.'), 4000);
    }
    return;
  }
  void activateApp(id);
}

function chooseCurrentCommand() {
  const selected = state.commandMatches[state.commandIndex];
  if (selected) void chooseCommand(selected.id);
}

function openAddPanel() {
  closeFind(false);
  elements.addForm.reset();
  elements.formError.hidden = true;
  void setOverlayMode('add');
  requestAnimationFrame(() => elements.customName.focus());
}

async function closeOverlay(restoreFocus = true) {
  if (!state.overlayMode) return;
  state.overlayMode = null;
  elements.overlay.hidden = true;
  try {
    await api.setOverlay(false);
  } catch {
    // The main process may be closing; there is nothing useful to recover here.
  }
  if (restoreFocus) api.focusContent();
}

async function submitCustomApp(event) {
  event.preventDefault();
  if (!elements.addForm.reportValidity()) return;

  elements.submitAdd.disabled = true;
  elements.formError.hidden = true;
  try {
    const item = await api.addApp({
      name: elements.customName.value,
      url: elements.customUrl.value,
    });
    elements.addForm.reset();
    await closeOverlay(false);
    showToast(`Đã thêm ${item.name}.`);
    await api.switchApp(item.id);
  } catch (error) {
    elements.formError.textContent = errorMessage(error, 'Không thêm được ứng dụng.');
    elements.formError.hidden = false;
  } finally {
    elements.submitAdd.disabled = false;
  }
}

function queueSplitRatio(ratio) {
  if (!state.split.enabled) return;
  state.split.ratio = ratio;
  pendingSplitRatio = ratio;
  elements.workspace.style.setProperty('--split-ratio', String(ratio));
  if (splitFrame) return;
  splitFrame = requestAnimationFrame(() => {
    splitFrame = null;
    if (pendingSplitRatio === null) return;
    api.setSplitRatio(pendingSplitRatio, false).catch(() => {});
  });
}

function splitRatioFromPointer(event) {
  const rect = elements.workspace.getBoundingClientRect();
  if (!rect.width) return state.split.ratio;
  return Math.max(0.2, Math.min(0.8, (event.clientX - rect.left) / rect.width));
}

function startSplitDrag(event) {
  if (!state.split.enabled || event.button !== 0) return;
  event.preventDefault();
  splitDragging = true;
  splitPointerId = event.pointerId;
  elements.splitter.setPointerCapture(event.pointerId);
  document.body.classList.add('is-resizing');
  queueSplitRatio(splitRatioFromPointer(event));
}

function moveSplitDrag(event) {
  if (!splitDragging || event.pointerId !== splitPointerId) return;
  queueSplitRatio(splitRatioFromPointer(event));
}

function endSplitDrag(event) {
  if (!splitDragging) return;
  if (event && event.pointerId !== undefined && event.pointerId !== splitPointerId) return;
  splitDragging = false;
  if (event) {
    try {
      elements.splitter.releasePointerCapture(splitPointerId);
    } catch {
      // Pointer capture may already have been released.
    }
  }
  splitPointerId = null;
  document.body.classList.remove('is-resizing');
  if (pendingSplitRatio !== null) {
    api.setSplitRatio(pendingSplitRatio, true).catch(() => {});
  }
}

function adjustSplitRatio(delta) {
  if (!state.split.enabled) return;
  const ratio = Math.max(0.2, Math.min(0.8, state.split.ratio + delta));
  state.split.ratio = ratio;
  elements.workspace.style.setProperty('--split-ratio', String(ratio));
  api.setSplitRatio(ratio, true).catch(() => {});
}

function bindSplitControls() {
  elements.splitButton.addEventListener('click', openSplitPicker);
  elements.splitter.addEventListener('pointerdown', startSplitDrag);
  elements.splitter.addEventListener('pointermove', moveSplitDrag);
  elements.splitter.addEventListener('pointerup', endSplitDrag);
  elements.splitter.addEventListener('pointercancel', endSplitDrag);
  elements.splitter.addEventListener('lostpointercapture', () => endSplitDrag());
  elements.splitter.addEventListener('dblclick', () => {
    if (!state.split.enabled) return;
    state.split.ratio = 0.5;
    elements.workspace.style.setProperty('--split-ratio', '0.5');
    api.setSplitRatio(0.5, true).catch(() => {});
  });
  elements.splitter.addEventListener('keydown', (event) => {
    if (!state.split.enabled) return;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      adjustSplitRatio(-0.02);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      adjustSplitRatio(0.02);
    } else if (event.key === 'Home') {
      event.preventDefault();
      state.split.ratio = 0.5;
      elements.workspace.style.setProperty('--split-ratio', '0.5');
      api.setSplitRatio(0.5, true).catch(() => {});
    }
  });
  window.addEventListener('blur', () => endSplitDrag());
}

function bindWindowControls() {
  elements.minimize.addEventListener('click', () => api.minimizeWindow());
  elements.maximize.addEventListener('click', () => api.toggleMaximizeWindow());
  elements.close.addEventListener('click', () => api.closeWindow());
  elements.titlebar.addEventListener('dblclick', (event) => {
    if (event.target.closest('button, input, .no-drag')) return;
    api.toggleMaximizeWindow();
  });
}

function bindFindControls() {
  elements.findInput.addEventListener('input', performFind);
  elements.findInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      findNext(!event.shiftKey);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeFind();
    }
  });
  elements.findPrev.addEventListener('click', () => findNext(false));
  elements.findNext.addEventListener('click', () => findNext(true));
  elements.findClose.addEventListener('click', () => closeFind());
}

function bindSettingsControls() {
  elements.settingAutostart.addEventListener('change', () => {
    void saveSettingsPatch({ autostart: elements.settingAutostart.checked });
  });
  elements.settingStartHidden.addEventListener('change', () => {
    void saveSettingsPatch({ startHidden: elements.settingStartHidden.checked });
  });
  elements.settingCloseTray.addEventListener('change', () => {
    void saveSettingsPatch({ closeToTray: elements.settingCloseTray.checked });
  });
  elements.settingMaxLive.addEventListener('change', () => {
    void saveSettingsPatch({ maxLiveApps: Number(elements.settingMaxLive.value) });
  });
  elements.settingDnd.addEventListener('change', () => {
    void saveSettingsPatch({ dnd: elements.settingDnd.checked });
  });
  elements.settingShortcutEnabled.addEventListener('change', () => {
    void saveSettingsPatch({
      globalShortcutEnabled: elements.settingShortcutEnabled.checked,
    });
  });
  elements.settingShortcut.addEventListener('change', () => {
    void saveSettingsPatch({
      globalShortcut: elements.settingShortcut.value.trim(),
    }, 'Đã lưu phím tắt.');
  });
  elements.settingShortcut.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      elements.settingShortcut.blur();
    }
  });
  elements.settingUpdateRepo.addEventListener('change', () => {
    void saveSettingsPatch({ updateRepo: elements.settingUpdateRepo.value.trim() });
  });

  elements.checkUpdates.addEventListener('click', async () => {
    const repo = elements.settingUpdateRepo.value.trim();
    if (!repo) {
      showToast('Nhập repo GitHub dạng owner/repo.', 3500);
      elements.settingUpdateRepo.focus();
      return;
    }
    const saved = await saveSettingsPatch({ updateRepo: repo });
    if (!saved) return;
    elements.updateStatus.textContent = 'Đang kiểm tra cập nhật…';
    try {
      applyUpdateStatus(await api.checkUpdates());
    } catch (error) {
      const message = errorMessage(error, 'Không kiểm tra được cập nhật.');
      elements.updateStatus.textContent = message;
      elements.updateStatus.dataset.state = 'error';
      showToast(message, 4200);
    }
  });
  elements.installUpdate.addEventListener('click', async () => {
    try {
      await api.installUpdate();
    } catch (error) {
      showToast(errorMessage(error, 'Không cài được cập nhật.'), 4200);
    }
  });
  elements.openUpdate.addEventListener('click', () => {
    if (!state.updateStatus.url) return;
    api.openUpdate(state.updateStatus.url).catch((error) => {
      showToast(errorMessage(error, 'Không mở được trang tải.'), 3500);
    });
  });

  elements.backupSettings.addEventListener('click', async () => {
    try {
      const result = await api.backupSettings();
      showToast(result?.path ? `Đã sao lưu: ${result.path}` : 'Không có cấu hình để sao lưu.', 5200);
    } catch (error) {
      showToast(errorMessage(error, 'Không sao lưu được cấu hình.'), 4200);
    }
  });
  elements.exportSettings.addEventListener('click', async () => {
    try {
      const result = await api.exportConfig();
      if (result?.path) showToast(`Đã xuất: ${result.path}`, 5200);
    } catch (error) {
      showToast(errorMessage(error, 'Không xuất được cấu hình.'), 4200);
    }
  });
  elements.importSettings.addEventListener('click', async () => {
    try {
      const result = await api.importConfig();
      if (!result?.canceled) {
        await closeOverlay(false);
        showToast('Đã nhập cấu hình và tải lại các app.', 4500);
      }
    } catch (error) {
      showToast(errorMessage(error, 'Không nhập được cấu hình.'), 4500);
    }
  });
  elements.openDataFolder.addEventListener('click', async () => {
    try {
      const error = await api.openDataFolder();
      if (error) showToast(error, 4200);
    } catch (error) {
      showToast(errorMessage(error, 'Không mở được thư mục dữ liệu.'), 4200);
    }
  });
  elements.reloadAll.addEventListener('click', async () => {
    try {
      await api.reloadAll();
      await closeOverlay(false);
      showToast('Đang tải lại tất cả app.');
    } catch (error) {
      showToast(errorMessage(error, 'Không tải lại được.'), 3500);
    }
  });
}

function bindControls() {
  putUiIcon(elements.back, 'back');
  putUiIcon(elements.forward, 'forward');
  putUiIcon(elements.reload, 'reload');
  putUiIcon(elements.external, 'external');
  putUiIcon(elements.search, 'search');
  putUiIcon(elements.splitButton, 'split');
  putUiIcon(elements.dndButton, 'dnd');
  putUiIcon(elements.settingsButton, 'settings');
  putUiIcon(elements.downloadButton, 'download');
  putUiIcon(elements.findIcon, 'search');
  putUiIcon(elements.findPrev, 'up');
  putUiIcon(elements.findNext, 'down');
  putUiIcon(elements.findClose, 'close');
  putUiIcon(elements.closeSettings, 'close');
  putUiIcon(elements.minimize, 'minimize');
  putUiIcon(elements.maximize, 'maximize');
  putUiIcon(elements.close, 'close');
  putUiIcon(elements.addButton, 'plus');
  putUiIcon(elements.switcherSearchIcon, 'search');
  putUiIcon(elements.closeAddPanel, 'close');
  putIcon(elements.activeIcon, 'custom', 'S');

  elements.back.addEventListener('click', () => api.goBack());
  elements.forward.addEventListener('click', () => api.goForward());
  elements.reload.addEventListener('click', () => api.reload());
  elements.external.addEventListener('click', async () => {
    try {
      await api.openExternal();
    } catch (error) {
      showToast(errorMessage(error, 'Không mở được trình duyệt.'), 3500);
    }
  });
  elements.search.addEventListener('click', () => openSwitcher('switch'));
  elements.dndButton.addEventListener('click', () => {
    void toggleDnd();
  });
  elements.settingsButton.addEventListener('click', () => {
    void openSettings();
  });
  elements.downloadButton.addEventListener('click', () => {
    void openDownloads();
  });
  elements.addButton.addEventListener('click', openAddPanel);
  bindSplitControls();
  bindFindControls();
  bindSettingsControls();
  elements.closeAddPanel.addEventListener('click', () => closeOverlay());
  elements.closeSettings.addEventListener('click', () => closeOverlay());
  elements.closeDownloads.addEventListener('click', () => closeOverlay());
  elements.clearDownloads.addEventListener('click', async () => {
    try {
      applyDownloads(await api.clearDownloads());
    } catch (error) {
      showToast(errorMessage(error, 'Không xóa được lịch sử tải.'), 3500);
    }
  });
  elements.cancelAdd.addEventListener('click', () => closeOverlay());
  elements.addForm.addEventListener('submit', submitCustomApp);
  elements.overlay.addEventListener('click', (event) => {
    if (event.target === elements.overlay) void closeOverlay();
  });

  elements.commandInput.addEventListener('input', () => {
    state.commandIndex = 0;
    renderCommands();
  });
  elements.commandInput.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      moveCommandSelection(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      moveCommandSelection(-1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      chooseCurrentCommand();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      void closeOverlay();
    }
  });

  bindWindowControls();

  document.addEventListener('keydown', (event) => {
    const modifier = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();

    if (event.key === 'Escape' && state.findOpen) {
      event.preventDefault();
      closeFind();
      return;
    }
    if (event.key === 'Escape' && state.overlayMode) {
      event.preventDefault();
      void closeOverlay();
      return;
    }
    if (modifier && key === 'k') {
      event.preventDefault();
      openSwitcher('switch');
      return;
    }
    if (state.overlayMode) return;

    if (modifier && key === 'f') {
      event.preventDefault();
      openFind();
      return;
    }
    if (modifier && key === 'j') {
      event.preventDefault();
      void openDownloads();
      return;
    }
    if (modifier && key === ',') {
      event.preventDefault();
      void openSettings();
      return;
    }

    if (modifier && !event.altKey && /^[1-9]$/.test(key)) {
      event.preventDefault();
      activateApp(state.apps[Number(key) - 1]?.id);
      return;
    }
    if (modifier && key === 'tab') {
      event.preventDefault();
      if (!state.apps.length) return;
      const current = Math.max(0, state.apps.findIndex((item) => item.id === state.activeId));
      const direction = event.shiftKey ? -1 : 1;
      activateApp(state.apps[(current + direction + state.apps.length) % state.apps.length].id);
      return;
    }
    if (event.altKey && key === 'arrowleft') {
      event.preventDefault();
      api.goBack();
      return;
    }
    if (event.altKey && key === 'arrowright') {
      event.preventDefault();
      api.goForward();
      return;
    }
    if (event.key === 'F5' || (modifier && !event.altKey && key === 'r')) {
      event.preventDefault();
      if (event.shiftKey) api.hardReload();
      else api.reload();
      return;
    }
    if (modifier && (key === '+' || key === '=')) {
      event.preventDefault();
      api.zoomIn();
      return;
    }
    if (modifier && key === '-') {
      event.preventDefault();
      api.zoomOut();
      return;
    }
    if (modifier && key === '0') {
      event.preventDefault();
      api.resetZoom();
    }
  });
}

function bindEvents() {
  api.onAppsChanged((items) => {
    state.apps = items;
    if (state.activeId) renderActiveIdentity(appById(state.activeId));
    renderRail();
    updateSplitVisual();
    if (state.overlayMode === 'command') renderCommands();
  });
  api.onNavigationState(updateNavigation);
  api.onWindowState(({ maximized }) => updateWindowState(maximized));
  api.onOpenSwitcher(() => openSwitcher('switch'));
  api.onOpenFind(() => openFind());
  api.onCloseFind(() => closeFind(false));
  api.onOpenSettings(() => {
    void openSettings();
  });
  api.onSettingsChanged((settings) => {
    applySettings(settings);
    if (state.overlayMode === 'settings') populateSettingsForm(settings);
  });
  api.onUpdateStatus((status) => applyUpdateStatus(status));
  api.onUnread((payload) => applyUnread(payload));
  api.onDownloadsChanged((records) => applyDownloads(records));
  api.onOpenDownloads(() => {
    void openDownloads();
  });
  api.onFindResult((result) => {
    if (!state.findOpen) return;
    const matches = Number(result?.matches) || 0;
    const active = Number(result?.activeMatch) || 0;
    elements.findCount.textContent = matches > 0 ? `${active}/${matches}` : '0/0';
  });
  api.onSplitState(updateSplitState);
  api.onDownloadState((payload) => {
    if (payload.state === 'progressing') {
      if (payload.percent === null) return;
      if (payload.percent < 100 && payload.percent % 20 !== 0) return;
      if (payload.percent === lastDownloadPercent) return;
      lastDownloadPercent = payload.percent;
      showToast(`Đang tải ${payload.filename} · ${payload.percent}%`, 5000);
    } else if (payload.state === 'completed') {
      lastDownloadPercent = null;
      showToast(`Đã tải ${payload.filename}.`);
    } else if (payload.state === 'cancelled' || payload.state === 'interrupted') {
      lastDownloadPercent = null;
      showToast(`Đã dừng tải ${payload.filename}.`, 4000);
    }
  });
  window.addEventListener('online', () => {
    api.networkOnline().catch(() => {});
  });
}

async function initialize() {
  bindControls();
  bindEvents();
  try {
    const [items, navigation, windowState, splitState, unread, settings, downloads, updateStatus] = await Promise.all([
      api.getApps(),
      api.getState(),
      api.getWindowState(),
      api.getSplitState(),
      api.getUnread(),
      api.getSettings(),
      api.getDownloads(),
      api.getUpdateStatus(),
    ]);
    state.apps = items;
    state.unread = unread?.counts && typeof unread.counts === 'object' ? unread.counts : {};
    applySettings(settings);
    applyDownloads(downloads);
    applyUpdateStatus(updateStatus);
    updateWindowState(windowState.maximized);
    updateSplitState(splitState);
    updateNavigation(navigation);
    state.initialized = true;
  } catch (error) {
    showToast(errorMessage(error, 'Không khởi động được giao diện.'), 5000);
  }
}

initialize();

'use strict';

const { contextBridge, ipcRenderer, webFrame } = require('electron');

contextBridge.exposeInMainWorld('gomNotificationBridge', {
  show: (payload) => ipcRenderer.send('web-notification:show', payload),
  close: (id) => ipcRenderer.send('web-notification:close', id),
});

const injectedScript = `(() => {
  if (window.__gomNotificationBridge) return;
  const bridge = window.gomNotificationBridge;
  const NativeNotification = window.Notification;
  if (!bridge || !NativeNotification) return;
  window.__gomNotificationBridge = true;

  const instances = new Map();
  let nextId = 1;

  class GomNotification extends EventTarget {
    constructor(title, options = {}) {
      super();
      this.title = String(title == null ? '' : title);
      this.body = String(options.body == null ? '' : options.body);
      this.tag = String(options.tag == null ? '' : options.tag);
      this.icon = typeof options.icon === 'string' ? options.icon : '';
      this.silent = Boolean(options.silent);
      this.id = nextId++;
      this.closed = false;
      instances.set(this.id, this);
      try {
        bridge.show({
          id: this.id,
          title: this.title,
          body: this.body,
          tag: this.tag,
          silent: this.silent,
        });
      } catch {
        // Ignore bridge failures; the native notification path is already replaced.
      }
    }

    close() {
      if (this.closed) return;
      this.closed = true;
      instances.delete(this.id);
      try { bridge.close(this.id); } catch {}
      this.dispatchEvent(new Event('close'));
    }

    static get permission() {
      return NativeNotification.permission;
    }

    static requestPermission(callback) {
      const promise = NativeNotification.requestPermission();
      if (typeof callback === 'function') promise.then(callback);
      return promise;
    }
  }

  Object.defineProperty(GomNotification, 'maxActions', {
    get: () => NativeNotification.maxActions,
  });

  window.Notification = GomNotification;
  window.__gomNotificationClick = (id) => {
    const instance = instances.get(Number(id));
    if (!instance) return;
    const event = new Event('click');
    instance.dispatchEvent(event);
    if (typeof instance.onclick === 'function') {
      try { instance.onclick(event); } catch {}
    }
  };
})();`;

try {
  void webFrame.executeJavaScript(injectedScript);
} catch (error) {
  console.error('Không cài được notification bridge:', error.message);
}

ipcRenderer.on('gom-notification-click', (_event, id) => {
  const numericId = Number(id);
  if (!Number.isFinite(numericId)) return;
  void webFrame.executeJavaScript(
    `window.__gomNotificationClick && window.__gomNotificationClick(${numericId})`,
  ).catch(() => {});
});

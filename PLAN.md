# Kế hoạch phát triển Gom

> Bản nháp để review.
>
> Mục tiêu: thêm tính năng, sửa login Google/OAuth, và đảm bảo mọi bản update
> không làm mất dữ liệu đăng nhập.
>
> **Trạng thái:** Phase 0 và Phase 1 đã được triển khai trong `0.1.1`.
> Phase 2 đã được triển khai trong `0.2.0`. Phase 3 đã được triển khai trong
> `0.3.0`. Phase 4 và Phase 5 đã được triển khai trong `0.4.0`.

## 1. Nguyên tắc bất biến về dữ liệu

Dữ liệu người dùng nằm trong `~/.config/Gom` (`app.getPath('userData')`), tách
khỏi thư mục cài đặt:

- RPM: `/opt/Gom`
- AppImage: file `.AppImage`
- Dev: thư mục source

Vì vậy, cập nhật binary không đụng tới dữ liệu. Điều này chỉ đúng nếu giữ các
giá trị sau:

| Thành phần | Giá trị phải giữ | Lý do |
| --- | --- | --- |
| Tên app | `Gom` (`app.setName('Gom')`) | quyết định đường dẫn `~/.config/Gom` |
| appId | `dev.gom.app` | desktop entry, đường dẫn cài đặt |
| Partition cũ | `persist:socialdock-v1` | chứa cookie, localStorage, IndexedDB |
| userData | `~/.config/Gom` | toàn bộ profile |
| Custom app id | `custom-<uuid>` | được tham chiếu trong preferences |

Không được làm:

- `rm -rf ~/.config/Gom` trong installer, uninstaller hoặc script update.
- Đổi tên partition cũ, hoặc copy partition khi app đang chạy.
- Ghi đè JSON trực tiếp; luôn dùng `JsonStore` (đã ghi atomic).
- Tự động xóa custom app không hợp lệ; đưa vào quarantine và báo lỗi.
- Chạy migration ngược từ schema mới về schema cũ.

## 2. Các mốc phát hành

| Version | Nội dung |
| --- | --- |
| `0.1.1` | Nền tảng an toàn dữ liệu + sửa OAuth popup |
| `0.2.0` | Settings, unread badge, mute/DND, global shortcut, autostart, per-app zoom, find bar |
| `0.3.0` | Notification bridge, favicon cho custom app, download manager, sắp xếp rail |
| `0.4.0` | Multi-account + auto-update AppImage + quy trình release |

Thứ tự này cố ý đặt data safety và OAuth lên trước: hai việc này ảnh hưởng trực
tiếp đến việc người dùng có đăng nhập được và có mất dữ liệu hay không.

---

## Phase 0 — Nền tảng an toàn dữ liệu (0.1.1)

### 0.1. Thêm schema version và migration runner

Tạo `src/profile.js`:

- `CURRENT_SCHEMA = 2`.
- `meta.json` trong userData:
  ```json
  {
    "schemaVersion": 2,
    "appVersion": "0.1.1",
    "migratedAt": "2026-12-01T10:00:00.000Z"
  }
  ```
- `migrateProfile({ store, userDataDir, appVersion })`:
  1. Đọc `meta.json`. Không có file = profile cũ, coi như schema `1`.
  2. Nếu `schemaVersion > CURRENT_SCHEMA`: không migrate, chỉ đọc các key cũ,
     hiện cảnh báo "profile được tạo bởi bản mới hơn".
  3. Nếu bằng nhau: no-op.
  4. Nếu nhỏ hơn: backup JSON trước, chạy từng bước theo thứ tự, ghi
     `meta.json` sau cùng.
- Migration `v1 -> v2`: chưa đổi dữ liệu; chỉ thêm metadata và chuẩn hóa
  `recentAppIds`. Đây là bước để kiểm tra framework trước khi thêm migration
  thật.
- Mỗi migration phải idempotent: chạy lại nhiều lần không đổi kết quả.

Tích hợp trong `createWindow()` **trước** khi đọc `preferences.json`:

```js
store = new JsonStore(app.getPath('userData'));
await migrateProfile({
  store,
  userDataDir: app.getPath('userData'),
  appVersion: app.getVersion(),
});
```

### 0.2. Backup và phục hồi

- `backupConfig(userDataDir, label)` copy các file JSON nhỏ:
  `preferences.json`, `custom-apps.json`, `permissions.json`,
  `window-state.json`, `meta.json`.
- Thư mục: `~/.config/Gom/backups/<timestamp>-<label>/`.
- Giữ 10 bản gần nhất; không xóa bản cuối cùng.
- Backup tự động:
  - Trước mỗi lần migration.
  - Trước khi cài update (Phase 5).
- Không copy partition Chromium khi app đang chạy. Full backup chỉ làm khi app
  đã thoát (xem `scripts/backup-profile.sh`).

### 0.3. Chống mất dữ liệu do file JSON hỏng

- Thêm `readJsonSafe()`:
  - Nếu `JSON.parse` lỗi: thử backup gần nhất.
  - Nếu không có backup: đổi tên file lỗi thành
    `<name>.corrupt-<timestamp>.json`, trả về fallback, ghi log.
  - Không ghi đè file lỗi bằng dữ liệu mặc định ngay.
- `loadCustomApps()` hiện `filter(isValidCustomApp)` rồi có thể ghi đè danh
  sách đã lọc. Sửa để:
  - Giữ nguyên file gốc.
  - App không hợp lệ được đưa vào quarantine, không bị xóa âm thầm.
- `permissions.json`: giữ các entry chưa biết thay vì lọc bỏ khi đọc.

### 0.4. Test và tài liệu

- `test/profile.test.js`:
  - Fresh profile.
  - Fixture profile v1.
  - Migration chạy 2 lần.
  - Unknown keys được giữ nguyên.
  - JSON hỏng được quarantine.
  - Backup được tạo và giữ đúng số lượng.
- Thêm biến môi trường chỉ dùng khi dev:
  `GOM_PROFILE_DIR=/tmp/gom-test-profile npm start` để test migration mà
  không đụng profile thật.
- Thêm mục "Dữ liệu và backup" vào `README.md`: vị trí profile, cách backup,
  cách restore, điều gì xảy ra khi update.

### Definition of Done

- Chạy app trên profile thật: chỉ thêm `meta.json` và `backups/`; cookie,
  custom app, preferences không đổi.
- `npm test` pass.
- Kill app giữa lúc migration rồi mở lại: không mất dữ liệu, migration chạy
  lại được.

---

## Phase 1 — Sửa login Google/OAuth (0.1.1)

### Nguyên nhân hiện tại

Trong `setupNavigation()` (`src/main.js`), mọi popup đều bị chặn và mở ra
trình duyệt ngoài:

```js
contents.setWindowOpenHandler(({ url }) => {
  openExternalUrl(url);
  return { action: 'deny' };
});
```

Google login thường chạy trong popup `accounts.google.com`. Popup đó mở bằng
trình duyệt ngoài, nên cookie được lưu ở trình duyệt ngoài; partition của Gom
không có cookie. Khi quay lại app, trang callback không có session nên trắng
hoặc vẫn ở trạng thái chưa đăng nhập. Ngoài ra `window.opener.postMessage`
cũng không hoạt động vì popup không cùng cửa sổ.

### Cách sửa

Cho phép **một số popup auth** mở bên trong Gom bằng `BrowserWindow` con, dùng
**cùng partition** với app đang mở. Các popup khác vẫn mở trình duyệt ngoài.

Tạo `src/auth.js`:

```js
const AUTH_HOSTS = [
  { host: 'accounts.google.com' },
  { host: 'accounts.youtube.com' },
  { host: 'appleid.apple.com' },
  { host: 'login.microsoftonline.com' },
  { host: 'login.live.com' },
  { host: 'github.com', path: /^\/(login|oauth|sessions)/ },
  { host: 'gitlab.com', path: /^\/oauth/ },
  { host: 'www.facebook.com', path: /^\/(dialog\/oauth|login|checkpoint|v\d+\.\d+\/dialog\/oauth)/ },
  { host: 'web.facebook.com', path: /^\/(dialog\/oauth|login|checkpoint)/ },
];

function isAuthPopupUrl(rawUrl, appUrl) {
  if (rawUrl === 'about:blank') return true;
  let url;
  try { url = new URL(rawUrl); } catch { return false; }
  if (url.protocol !== 'https:') return false;
  if (url.origin === new URL(appUrl).origin) return true;
  return AUTH_HOSTS.some(({ host, path }) => (
    url.hostname === host && (!path || path.test(url.pathname))
  ));
}
```

Lưu ý: so khớp `hostname === host`, không dùng `includes()` để tránh
`accounts.google.com.evil.com`. `about:blank` được phép vì nhiều flow OAuth mở
form POST qua popup trắng; sau đó cửa sổ con chỉ được điều hướng bằng `https:`
(hoặc `about:blank`), mọi protocol khác bị chặn.

Trong `setupNavigation()`:

```js
contents.setWindowOpenHandler(({ url }) => {
  if (isAuthPopupUrl(url, entry.app.url)) {
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        parent: mainWindow,
        width: 520,
        height: 680,
        autoHideMenuBar: true,
        webPreferences: {
          partition: entry.partition,
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          spellcheck: false,
        },
      },
    };
  }
  openExternalUrl(url);
  return { action: 'deny' };
});
```

Cần refactor nhỏ: `createAppView()` lưu `partition` vào `entry` (hiện đang
hard-code `persist:socialdock-v1`). Phase 4 (multi-account) sẽ dùng lại field
này.

Xử lý cửa sổ con:

- `contents.on('did-create-window', (child) => setupAuthChild(child, entry))`.
- `setupAuthChild`:
  - `child.setMenu(null)`.
  - Gắn lại `setWindowOpenHandler` cho popup con: auth host thì cho phép,
    còn lại mở trình duyệt ngoài.
  - `will-navigate`: chỉ cho `https:` và `about:blank`; chặn `file:`,
    `javascript:`, `data:`.
  - Theo dõi khi popup quay về origin của app (`did-navigate`) để đánh dấu
    `authCompleted`.
  - Khi popup đóng: nếu `authCompleted`, reload app view để nhận session mới.
    Nếu người dùng hủy, không reload.
  - Giữ reference trong `Set` để không bị GC; xóa khi đóng.
  - Khi app quit, đóng hết auth window.
- Không cấp preload cho auth window; giữ sandbox, không Node.

### User-Agent

Hiện `appSession.setUserAgent()` đã bỏ token `Electron` và `Gom`. Giữ nguyên,
và kiểm tra lại:

- `navigator.userAgent` không chứa `Electron`.
- Nếu Google vẫn báo "This browser or app may not be secure", thử:
  - Override `navigator.userAgentData.brands` qua preload (spike riêng).
  - Hoặc dùng Chrome UA đầy đủ.
- Đây là rủi ro cần test sớm, không nên đợi đến cuối.

### Test matrix

- Custom app dùng Google Sign-In (Notion, Linear, Slack...).
- Discord hoặc LinkedIn đăng nhập bằng Google.
- Messenger đăng nhập bằng Facebook.
- Popup bị hủy giữa chừng.
- Popup không phải auth vẫn mở trình duyệt ngoài.
- Host giả `accounts.google.com.evil.com` bị chặn.
- Đăng nhập xong, thoát và mở lại Gom: session còn.
- `window.opener.postMessage` hoạt động.

### Rủi ro

Google có thể vẫn chặn Electron dựa trên dấu hiệu embedded browser. Nếu vậy,
cần ghi rõ giới hạn trong README và cân nhắc workaround UA. Không nên hứa
"Google login chắc chắn chạy" trước khi test thực tế.

---

## Phase 2 — Settings và quick wins (0.2.0)

### 2.1. Settings panel

Thêm overlay `settings` trong `index.html`, mở bằng `Ctrl+,` hoặc nút trên
titlebar. Nội dung:

- **Chung:** khởi động cùng hệ thống, khởi động ẩn, đóng xuống khay, ngôn ngữ
  (nếu làm i18n sau).
- **Thông báo:** DND, mute từng app, badge chưa đọc.
- **Ứng dụng:** danh sách app, zoom từng app, xóa phiên từng app.
- **Dữ liệu:** backup ngay, mở thư mục dữ liệu, export/import config.
- **Giới thiệu:** phiên bản, kiểm tra cập nhật.

Preferences mở rộng (đọc có validate, thiếu thì dùng default):

```js
{
  closeToTray: true,
  startHidden: false,
  autostart: false,
  dnd: false,
  globalShortcut: 'Super+Shift+G',
  maxLiveApps: 3,
  appSettings: {
    zalo: { muted: false, zoom: 0, unreadPattern: '' }
  }
}
```

`MAX_LIVE_APPS` chuyển từ const sang `preferences.maxLiveApps`, clamp `1..3`.

### 2.2. Unread badge

- Trong `setupNavigation()`, bắt `page-title-updated`.
- Parse số từ title:
  - Mặc định: `(3)`, `[3]`, `•`.
  - Cho phép regex riêng per app trong `appSettings[appId].unreadPattern`.
- Gửi IPC `apps:unread` xuống renderer.
- Rail: badge đỏ góc trên bên phải icon, cap `99+`.
- Tray: tooltip `Gom · 5 tin chưa đọc`.
- Không xóa badge khi chuyển app; chỉ xóa khi title không còn số.
- Nếu site không đưa số vào title: hiện dot khi có notification (làm ở Phase 3).

### 2.3. Mute và DND

- `webContents.setAudioMuted(true)` cho app bị mute.
- Menu chuột phải rail: "Tắt tiếng" / "Bật tiếng".
- DND toàn cục:
  - Mute tất cả app.
  - Ẩn badge trên tray (vẫn giữ badge rail nếu muốn).
  - Phase 3 sẽ chặn notification thật sự; Phase 2 chỉ mute âm thanh.

### 2.4. Global shortcut, autostart, start hidden

- `globalShortcut.register(preferences.globalShortcut, toggleWindow)`.
- Đổi shortcut trong Settings; nếu đăng ký thất bại, hiện toast.
- Unregister trong `will-quit`.
- Autostart trên Linux: `app.setLoginItemSettings` **không hoạt động**.
  Tạo/xóa `~/.config/autostart/gom.desktop`:
  - `Exec` = `process.env.APPIMAGE` nếu chạy AppImage, ngược lại
    `app.getPath('exe')`.
  - Thêm `--hidden`.
  - Escape đúng chuẩn Desktop Entry.
- `--hidden`: không show window khi `ready-to-show`; vẫn tạo tray.

### 2.5. Per-app zoom

- `preferences.appSettings[appId].zoom`, fallback `preferences.zoomLevel` cũ.
- Áp dụng khi tạo view và khi switch.
- Giữ `preferences.zoomLevel` để bản cũ vẫn đọc được.

### 2.6. Find bar và hard reload

- `Ctrl+F`: mở find bar nhỏ; dùng
  `webContents.findInPage()` và event `found-in-page`.
- `Enter` / `Shift+Enter`: next / previous.
- `Esc`: `stopFindInPage('clearSelection')`.
- `Ctrl+Shift+R`: `reloadIgnoringCache()`.

### 2.7. Tự phục hồi

- `did-fail-load` (main frame, trừ lỗi `-3`): retry 3 lần với backoff
  2s/4s/8s.
- `powerMonitor.on('resume')`: reload các view đang crash hoặc trắng.
- Khi mạng có lại: reload các view lỗi.
- Lệnh "Tải lại tất cả" trong command palette/Settings.

---

## Phase 3 — Thông báo, favicon, download, rail (0.3.0)

### 3.1. Notification bridge (spike trước)

Mục tiêu: click notification mở đúng app; DND chặn được notification; không
bắn trùng khi cửa sổ đang mở.

Hướng làm:

- Thêm `src/app-preload.js` cho các `WebContentsView`.
- Override `window.Notification` trong main world bằng preload
  (`contextBridge.executeInMainWorld` hoặc `webFrame.executeJavaScript`).
- Wrapper gửi `{ title, body, tag, silent }` qua IPC xuống main.
- Main tạo `new Notification()` của Electron:
  - `icon` = icon app.
  - `click` -> `showExistingWindow()` + `switchApp(instanceId)`.
  - Tôn trọng `preferences.dnd` và `appSettings[id].muted`.
  - Dedupe theo `tag`.
- Giữ `Notification.permission = 'granted'` và `requestPermission()` để page
  không bị lỗi.

Đây là phần rủi ro kỹ thuật; làm spike nhỏ trước. Nếu không khả thi, giữ
notification gốc và chỉ dùng badge từ title.

### 3.2. Favicon cho custom app

- Bắt `page-favicon-updated`.
- Chọn favicon HTTPS đầu tiên; fetch trong main, giới hạn kích thước
  (ví dụ 64 KB), chuyển thành data URL.
- Lưu `iconData` vào `custom-apps.json`.
- Renderer hiển thị data URL (CSP hiện đã cho `img-src 'self' data:`).
- Fallback về icon `custom` + tone nếu lỗi.
- Không đổi icon của built-in app.

### 3.3. Download manager

- Main lưu danh sách download đang chạy/đã xong.
- Thêm nút download trên titlebar và popover:
  - Tên file, phần trăm, trạng thái.
  - Mở file / mở thư mục / hủy.
  - Xóa lịch sử đã xong.
- Giữ `will-download` hiện tại; bổ sung state.

### 3.4. Sắp xếp và ghim rail

- `preferences.appOrder` (mảng ID) và `preferences.pinned`.
- Kéo-thả đổi thứ tự; menu chuột phải có "Ghim lên đầu", "Di chuyển lên/xuống".
- Lưu ngay sau khi đổi.

### 3.5. Quản lý dữ liệu trong Settings

- Backup JSON ngay.
- Export/import config (có confirm và backup trước khi import).
- Mở thư mục dữ liệu.
- Xóa phiên từng app:
  - Confirm rõ "sẽ đăng xuất".
  - Dispose view trước, gọi `session.clearStorageData()`.
  - Không xóa custom app hay preferences.

---

## Phase 4 — Multi-account (0.4.0)

### 4.1. Nguyên tắc an toàn

Không migrate/copy partition của tài khoản cũ. Cách an toàn nhất:

- App mặc định (Zalo, WhatsApp...) tiếp tục dùng partition cũ
  `persist:socialdock-v1`.
- Tài khoản mới dùng partition mới `persist:gom-<uuid>` và đăng nhập lại.
- Không copy cookie/localStorage giữa các partition khi app đang chạy.
- Xóa tài khoản: mặc định chỉ xóa metadata, **giữ partition**; muốn xóa dữ liệu
  phải chọn riêng "Xóa dữ liệu phiên" và confirm.

### 4.2. Data model

Thêm `instances.json`:

```json
[
  {
    "id": "zalo-2",
    "appId": "zalo",
    "name": "Zalo (2)",
    "partition": "persist:gom-<uuid>",
    "createdAt": "..."
  }
]
```

- `getApps()` trả về app mặc định + instances.
- Instance ID dùng trong `recentAppIds`, split view, badge, mute, zoom.
- Giới hạn tổng instance (ví dụ 30) và vẫn giữ `maxLiveApps` = 3.

### 4.3. UI

- Menu chuột phải app: "Thêm tài khoản…".
- Hỏi tên (mặc định `Zalo (2)`), tạo instance, switch sang.
- Settings > Ứng dụng: danh sách tài khoản, nút xóa.
- Có thể split hai instance của cùng app (Zalo + Zalo 2).

### 4.4. Test

- Tạo Zalo 2, đăng nhập, restart: cả hai session còn.
- Xóa Zalo 2: Zalo 1 không bị ảnh hưởng.
- Split Zalo 1 + Zalo 2.
- Update version: `instances.json` còn, partition còn.

---

## Phase 5 — Update và release (0.4.0)

### 5.1. Cơ chế update

- **AppImage:** dùng `electron-updater` (`AppImageUpdater`).
  - `build.publish` trỏ GitHub Releases.
  - Nút "Kiểm tra cập nhật" trong Settings (chỉ bản đóng gói).
  - `update-downloaded` -> backup config -> hỏi "Khởi động lại để cập nhật".
  - `quitAndInstall()`.
- **RPM:** `electron-updater` không hỗ trợ RPM.
  - Phát hiện không có `process.env.APPIMAGE`.
  - Check GitHub release, mở trang tải RPM hoặc hướng dẫn `dnf upgrade`.
  - Không tự thay file RPM khi app đang chạy.
  - Có thể làm repo `createrepo_c` sau để `dnf upgrade gom` hoạt động.

### 5.2. Thứ tự khi update

1. Tải bản mới.
2. Backup JSON config (`backupConfig('pre-update-<version>')`).
3. Người dùng chọn restart.
4. Binary mới chạy.
5. `migrateProfile()` chạy trước khi mở window.
6. Nếu migration lỗi: restore backup, hiện dialog, không ghi đè dữ liệu.
7. Ghi `meta.json` với `appVersion` mới.

### 5.3. Chống mất dữ liệu khi update

- Không đổi `app.setName`, `appId`, partition cũ.
- Không đụng `~/.config/Gom` trong `%post`, `%postun`, AppImage updater.
- Backup trước migration/update.
- Migration chỉ thêm/sửa key, không xóa key lạ.
- Downgrade: nếu `meta.schemaVersion` mới hơn, không migrate ngược; bản cũ bỏ
  qua key lạ và vẫn dùng được dữ liệu cũ.
- Test upgrade thật:
  1. Cài `0.1.0`, đăng nhập Zalo/WhatsApp, thêm custom app, đổi zoom.
  2. Nâng cấp lên bản mới bằng `dnf upgrade` và bằng AppImage.
  3. Kiểm tra session, custom app, preferences, permissions, window state.
  4. Kiểm tra `meta.json`, backup.
  5. Cài lại bản cũ (downgrade) và kiểm tra app vẫn mở, dữ liệu còn.

### 5.4. Release checklist

- [ ] Tăng version trong `package.json`.
- [ ] Cập nhật `CHANGELOG.md`.
- [ ] `npm test` pass.
- [ ] Build AppImage + RPM.
- [ ] Test fresh install.
- [ ] Test upgrade từ bản trước bằng profile copy.
- [ ] Test downgrade.
- [ ] Test JSON hỏng.
- [ ] Kiểm tra `~/.config/Gom` không bị xóa khi `dnf remove gom`.
- [ ] Upload artifact + `latest-linux.yml` + checksum.
- [ ] Tag release (nên `git init` nếu chưa có repo).

---

## 6. Backup / restore thủ công

Full backup (khi Gom đã thoát):

```bash
rsync -a \
  --exclude 'Cache' \
  --exclude 'Code Cache' \
  --exclude 'GPUCache' \
  --exclude 'DawnGraphiteCache' \
  --exclude 'DawnWebGPUCache' \
  --exclude 'Crashpad' \
  --exclude 'Singleton*' \
  ~/.config/Gom/ "$HOME/Backups/Gom-profile/"
```

Restore:

1. Thoát hẳn Gom.
2. Đổi tên `~/.config/Gom` cũ thành `~/.config/Gom.bak`.
3. Copy backup vào `~/.config/Gom`.
4. Mở Gom, kiểm tra đăng nhập.

Lưu ý: không copy profile khi Gom đang chạy; Chromium có thể đang ghi
SQLite/LevelDB và bản copy sẽ hỏng.

---

## 7. Rủi ro và cách xử lý

| Rủi ro | Cách xử lý |
| --- | --- |
| Google chặn Electron OAuth | Test sớm; thử UA/userAgentData; ghi rõ giới hạn nếu không qua |
| Copy partition khi đang chạy làm hỏng cookie | Không copy; tài khoản mới đăng nhập lại |
| Migration lỗi giữa chừng | Backup trước; migration idempotent; ghi meta sau cùng |
| Update RPM không tự động | AppImage auto-update; RPM chỉ nhắc tải |
| Multi-account tăng RAM | Giữ `maxLiveApps` 3; giới hạn số instance |
| Notification bridge không khả thi | Spike trước; fallback badge từ title |
| Mất dữ liệu do đổi tên app/partition | Ghi invariant vào README và review kỹ mọi PR |

---

## 8. Thứ tự thực hiện đề xuất

1. **0.1.1:** Phase 0 + Phase 1. Đây là bản vá an toàn, nên phát hành trước.
2. **0.2.0:** Settings + badge + mute + shortcut/autostart + zoom + find.
3. **0.3.0:** Notification bridge + favicon + download + rail.
4. **0.4.0:** Multi-account.
5. **0.5.0:** Auto-update + release checklist.

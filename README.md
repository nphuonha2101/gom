# Gom

Gom Zalo, WhatsApp, Telegram, Messenger và các web app khác vào một cửa sổ Linux và Windows nhẹ, gọn.

## Tính năng

- Giao diện theo theme sáng/tối của hệ thống.
- Rail ứng dụng 64 px và title bar 42 px để tiết kiệm diện tích.
- Chuyển app bằng chuột, `Ctrl + 1…9` hoặc bảng lệnh `Ctrl + K`.
- **Split view:** mở hai web app song song, kéo vạch giữa để đổi kích thước.
- Giữ **1–3 app gần nhất** (cấu hình trong Cài đặt). App vượt giới hạn sẽ thay app ít dùng nhất.
- **Multi-account:** thêm nhiều tài khoản cho cùng một dịch vụ (2 Zalo, 2 WhatsApp...), mỗi tài khoản một phiên riêng.
- Kiểm tra cập nhật qua GitHub Releases: AppImage và bản Windows NSIS tự tải/cài; RPM hiển thị link tải.
- Badge tin chưa đọc trên rail và tooltip khay.
- Thông báo web có thể bấm để mở đúng app; DND chặn thông báo và âm thanh.
- Tắt tiếng từng app, đổi độ thu phóng riêng cho từng app.
- Custom app tự lấy favicon sau lần mở đầu tiên.
- Kéo-thả để đổi thứ tự icon trên rail; chuột phải để ghim lên đầu.
- Trình quản lý tải xuống (`Ctrl + J`): tiến độ, mở tệp/thư mục, hủy.
- Cài đặt khởi động cùng hệ thống, khởi động ẩn, đóng xuống khay và phím tắt toàn cục.
- Xuất/nhập cấu hình; xóa dữ liệu trang của từng app.
- Tìm trong trang bằng `Ctrl + F`, tải lại bỏ cache bằng `Ctrl + Shift + R`.
- Tự thử lại khi trang lỗi mạng và tải lại app bị lỗi sau khi máy thức dậy.
- Ẩn xuống khay khi đóng; các app gần đây tiếp tục nhận thông báo.
- Giữ cookie, localStorage và IndexedDB qua các lần mở.
- Có sẵn Zalo, WhatsApp, Telegram, Messenger, Facebook, Instagram, Discord và LinkedIn.
- Thêm tối đa 20 web app HTTPS; chuột phải vào icon tùy chỉnh để xóa.
- Đăng nhập Google, Facebook, Microsoft, Apple... qua popup OAuth ngay trong Gom.
- Tải file, mở liên kết ngoài, quyền camera/micro và menu chuột phải.

## Chạy khi phát triển

Yêu cầu Node.js 22 trở lên.

```bash
cd /mnt/Projects/gom
npm install
npm start
```

Xem log:

```bash
npm run dev
```

Để thử migration hoặc bản mới mà không đụng profile thật:

```bash
GOM_PROFILE_DIR=/tmp/gom-test-profile npm start
```

Nếu popup đăng nhập lỗi, chạy `GOM_DEBUG_AUTH=1 npm run dev` để xem log `[auth]`
trong terminal.

## Đăng nhập Google/Facebook

Popup đăng nhập của Google, Facebook, Microsoft, Apple, GitHub... được mở trong
một cửa sổ con dùng chung phiên với web app. Nhờ vậy cookie được lưu trong Gom
và trang gọi lại (`window.opener`, `postMessage`) vẫn hoạt động. Các popup
không phải đăng nhập vẫn mở bằng trình duyệt mặc định.

Nếu một nhà cung cấp chặn Electron hoặc dùng host chưa có trong danh sách,
đăng nhập có thể không hoàn tất. Khi đó cần bổ sung host vào `src/auth.js`.

## Chia đôi màn hình

1. Bấm nút chia đôi trên titlebar.
2. Chọn app thứ hai trong bảng xuất hiện.
3. Kéo vạch giữa để đổi tỉ lệ; nhấp đúp vạch để về 50/50.
4. Bấm vào khung muốn đổi, rồi chọn app khác ở rail, `Ctrl + 1…9` hoặc `Ctrl + K`.
5. Bấm nút chia đôi lần nữa để thoát.

Trong split view, titlebar và phím tắt áp dụng cho khung đang focus. Rail đánh dấu app của khung đó.

## Cài đặt

Mở bằng `Ctrl + ,` hoặc nút cài đặt trên titlebar.

- **Chung:** khởi động cùng hệ thống, khởi động ẩn, đóng xuống khay, số app chạy nền (1–3).
- **Thông báo:** DND toàn cục. DND tắt âm thanh, đóng thông báo đang hiện và chặn thông báo mới.
- **Phím tắt:** bật/tắt và đổi tổ hợp ẩn/hiện Gom. Mặc định là `Super + Shift + G`.
- **Dữ liệu:** sao lưu, xuất/nhập cấu hình, mở thư mục `~/.config/Gom`, tải lại tất cả app.

Tắt tiếng từng app bằng chuột phải vào icon trên rail. Cùng menu đó có **Ghim lên đầu**, **Thêm tài khoản**, **Xóa dữ liệu trang** và **Xóa tài khoản**. Mỗi tài khoản thêm mới dùng partition riêng; tài khoản gốc vẫn giữ partition cũ. Kéo-thả icon để đổi thứ tự; thứ tự được lưu lại. Custom app sẽ tự lấy favicon sau lần mở đầu tiên.

## Cập nhật

- Bản AppImage có thể tự tải bản mới qua GitHub Releases. Nhập repo dạng `owner/repo` trong **Cài đặt → Cập nhật**.
- Bản RPM không tự cài; khi có bản mới, Gom mở trang tải RPM.
- Trước khi cài update, Gom tự backup JSON vào `~/.config/Gom/backups/`.
- Repo release cần có AppImage, RPM, `.exe` NSIS, `latest-linux.yml`, `latest.yml` và checksum do `electron-builder` tạo.

## Phím tắt

| Phím tắt | Chức năng |
| --- | --- |
| `Ctrl + 1…9` | Mở app tương ứng / thay app ở khung đang focus |
| `Ctrl + Tab` | Chuyển sang app kế tiếp |
| `Ctrl + Shift + Tab` | Chuyển về app trước |
| `Ctrl + K` | Mở bảng chuyển app nhanh |
| `Ctrl + F` | Tìm trong trang |
| `Ctrl + J` | Mở quản lý tải xuống |
| `Ctrl + ,` | Mở cài đặt |
| `Alt + Left` / `Alt + Right` | Quay lại / đi tiếp |
| `Ctrl + R` / `F5` | Tải lại trang |
| `Ctrl + Shift + R` | Tải lại bỏ cache |
| `Ctrl + +` / `Ctrl + -` | Phóng to / thu nhỏ |
| `Ctrl + 0` | Đặt lại thu phóng 100% |
| `Super + Shift + G` | Ẩn/hiện Gom (đổi được trong Cài đặt) |
| `Esc` | Đóng tìm kiếm, bảng chuyển app hoặc form thêm app |
| Nút đóng cửa sổ | Ẩn xuống khay, không thoát app |

## Đóng gói cho Linux

Cần `rpmbuild` để tạo gói RPM trên Fedora/RHEL:

```bash
sudo dnf install rpm-build
```

Build cả AppImage và RPM:

```bash
npm run dist
```

File trong `release/`:

- `Gom-0.5.0-x86_64.AppImage`
- `Gom-0.5.0-x86_64.rpm`
- `latest-linux.yml` (metadata cho AppImage auto-update)

Chỉ build một định dạng:

```bash
npm run dist:appimage
npm run dist:rpm
```

Cài RPM:

```bash
sudo dnf install ./release/Gom-0.5.0-x86_64.rpm
```

### Phát hành bản cập nhật

Repo phát hành là `nphuonha2101/gom` (public). GitHub Actions sẽ build và tạo draft release khi push tag:

```bash
# tăng version trong package.json trước
git tag v0.5.1
git push origin main v0.5.1
```

Workflow `.github/workflows/release.yml` build AppImage + RPM trên Linux và NSIS trên Windows, upload kèm `latest-linux.yml` / `latest.yml` vào draft release. Kiểm tra draft, test cài/update rồi publish thủ công. AppImage và NSIS tự cập nhật khi có bản mới; RPM mở trang tải.

Build thủ công trên máy:

```bash
npm run dist:appimage   # Linux AppImage
npm run dist:rpm        # Linux RPM (cần rpmbuild)
npm run dist:win        # Windows NSIS (chạy trên Windows hoặc Linux + Wine)
```

Trong **Cài đặt → Cập nhật**, repo mặc định là `nphuonha2101/gom`; có thể nhập repo khác nếu tự host.

Gỡ cài đặt:

```bash
sudo dnf remove gom
```

AppImage chạy trực tiếp, không cần cài:

```bash
chmod +x release/Gom-0.5.0-x86_64.AppImage
./release/Gom-0.5.0-x86_64.AppImage
```

AppImage không tự tạo entry trong menu ứng dụng. Muốn có icon/menu, tạo `~/.local/share/applications/gom.desktop` trỏ `Exec` tới AppImage (hoặc một wrapper ổn định), đặt `Icon` tới file PNG và `StartupWMClass=gom`; hoặc dùng AppImageLauncher. Nếu tên file AppImage có version, nên dùng wrapper để entry vẫn đúng sau khi auto-update đổi tên file.

Gói RPM được tạo trực tiếp bằng `rpmbuild` trong `scripts/build-rpm.sh`.

## Đóng gói cho Windows

Bản Windows dùng NSIS, cài theo user hiện tại (không cần quyền admin):

```bash
npm run dist:win
```

File trong `release/`:

- `Gom-0.5.0-x64.exe`
- `latest.yml` (metadata cho auto-update)

Nên build trên Windows hoặc dùng GitHub Actions. Cross-build từ Linux cần Wine. Bản chưa ký số có thể bị SmartScreen cảnh báo; thêm chứng chỉ code signing khi phát hành rộng rãi.

Windows dùng chung dữ liệu với bản Linux qua `app.getPath('userData')`, nhưng đường dẫn là `%APPDATA%\Gom` thay vì `~/.config/Gom`.

## RAM và thông báo

Gom giữ tối đa số app chạy nền đã chọn (1–3, mặc định 3), gồm app đang hiển thị và các app chạy ẩn. Chuyển lại một trong các app này không phải tải lại trang. Mở app vượt giới hạn sẽ đóng app ít dùng nhất. Mỗi tài khoản thêm mới được tính như một app riêng.

Các app gần nhất được khôi phục sau khi mở lại Gom. Giới hạn nằm trong **Cài đặt → App chạy nền**; hạ xuống `1` nếu muốn tiết kiệm RAM tối đa.

Thông báo web được bật cho các app đã nạp. Khi cửa sổ ẩn xuống khay, các app đang giữ vẫn chạy và có thể gửi thông báo hệ thống. App nằm ngoài nhóm đang giữ sẽ không nhận thông báo cho tới khi được mở lại. Việc website có gửi thông báo hay không còn phụ thuộc phần cài đặt thông báo của chính website đó; có thể tắt toàn bộ trong cài đặt thông báo của desktop.

Electron vẫn có các tiến trình nền cần thiết (browser, GPU, network). RAM thực tế phụ thuộc web app và số trang đang giữ.

## Cập nhật và backup

- Cập nhật AppImage hoặc `dnf upgrade` chỉ thay phần binary; profile trong `~/.config/Gom` được giữ nguyên.
- Trước mỗi lần migration schema, Gom tự backup các file JSON vào `~/.config/Gom/backups/` và giữ 10 bản gần nhất.
- File JSON hỏng được đổi tên thành `*.corrupt-<timestamp>` rồi khôi phục từ backup gần nhất; không ghi đè âm thầm.
- `dnf remove gom` không xóa `~/.config/Gom`. Muốn xóa dữ liệu, phải xóa thư mục này sau khi thoát Gom.
- Backup thủ công: thoát hẳn Gom rồi copy `~/.config/Gom` (có thể bỏ qua `Cache`, `Code Cache`, `GPUCache` để nhẹ hơn).

## Dữ liệu và quyền riêng tư

- Phiên web dùng partition persistent, tách khỏi trình duyệt hệ thống.
- Cấu hình, app tùy chỉnh, app gần đây và quyền đã cấp nằm trong `~/.config/Gom/` (Linux) hoặc `%APPDATA%\Gom` (Windows).
- `meta.json` lưu schema profile; `backups/` chứa bản sao JSON trước khi migrate.
- `instances.json` lưu tài khoản thêm; mỗi tài khoản dùng partition `persist:gom-*` riêng, tài khoản gốc vẫn dùng `persist:socialdock-v1`.
- Xuất cấu hình gồm preferences, custom app, tài khoản và quyền đã cấp; không chứa cookie hay mật khẩu.
- Xóa dữ liệu trang chỉ xóa storage/cookie của origin app đó; app khác không bị ảnh hưởng.
- Lần đầu chạy bản Gom, dữ liệu cũ trong `~/.config/SocialDock/` được chuyển sang `~/.config/Gom/` để giữ phiên đăng nhập.
- Camera, micro và vị trí cần xác nhận theo từng website. Thông báo web được bật cho app HTTPS đã nạp.
- Chỉ URL `https://` được thêm vào danh sách.
- Liên kết mở tab mới thường được chuyển sang trình duyệt mặc định.
- Nút đóng chỉ ẩn xuống khay. Chọn **Thoát Gom** trong menu khay để dừng hoàn toàn. Nếu desktop không hiển thị khay, mở lại Gom từ menu ứng dụng.

Để xóa toàn bộ dữ liệu, thoát hẳn Gom rồi xóa `~/.config/Gom`.

## Lưu ý về bản web

Gom là lớp bọc website, không phải client native. Gọi thoại/video, thông báo nền và chia sẻ màn hình phụ thuộc website, trình duyệt nhúng và chính sách của dịch vụ. Trang web nào hỗ trợ trên Linux/Windows thì Gom mới dùng được.

## Cấu trúc

```text
.github/workflows/     CI test và release đa nền tảng
src/
  main.js              Cửa sổ, cache app, split view, tray và IPC
  preload.js           API IPC an toàn cho giao diện
  app-preload.js       Bridge thông báo web cho từng app
  apps.js              Danh sách app và kiểm tra URL
  auth.js              Nhận diện popup OAuth được mở trong Gom
  favicon.js           Chọn và kiểm tra favicon custom app
  instances.js         Chuẩn hóa tài khoản và partition riêng
  profile.js           Schema, migration và backup JSON
  settings.js          Chuẩn hóa preferences và helper theo app
  store.js             Lưu JSON nguyên tử
  unread.js            Đọc số tin chưa đọc từ tiêu đề trang
  update.js            So sánh phiên bản và chuẩn hóa repo GitHub
  renderer/
    index.html         Rail, title bar, split divider và bảng lệnh
    styles.css         Giao diện theo theme hệ thống
    app.js             Chuyển app, split kéo thả, tìm kiếm, phím tắt
    icons.js           Icon UI SVG và map logo app mặc định
    phosphor-icons.js  Bộ icon UI Phosphor (regular weight)
    icons/             Logo gốc PNG cho app mặc định
    icon.png           Icon mark trên titlebar
build/
  icon.svg             Icon nguồn
  icon.png             Icon ứng dụng và tray
  icon.ico             Icon Windows NSIS
scripts/
  build-rpm.sh         Đóng gói RPM bằng rpmbuild
test/
  apps.test.js         Kiểm tra cấu hình app
  auth.test.js         Kiểm tra nhận diện popup OAuth
  favicon.test.js      Kiểm tra favicon và data URL
  instances.test.js    Kiểm tra tài khoản và partition
  profile.test.js      Kiểm tra migration, backup và file hỏng
  settings.test.js     Kiểm tra chuẩn hóa preferences
  store.test.js        Kiểm tra ghi JSON đồng thời
  unread.test.js       Kiểm tra đọc badge từ tiêu đề
  update.test.js       Kiểm tra so sánh phiên bản và repo
```

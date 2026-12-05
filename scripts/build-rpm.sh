#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if ! command -v rpmbuild >/dev/null 2>&1; then
  echo "Thiếu rpmbuild. Cài bằng: sudo dnf install rpm-build" >&2
  exit 1
fi

VERSION="$(node -p "require('./package.json').version")"
ARCH="$(uname -m)"
BUILD_DIR="$(mktemp -d "${TMPDIR:-/tmp}/gom-rpm.XXXXXX")"
trap 'rm -rf "$BUILD_DIR"' EXIT

echo "Đóng gói ứng dụng..."
./node_modules/.bin/electron-builder --linux dir

APP_DIR="$ROOT/release/linux-unpacked"
ICON="$ROOT/build/icon.png"
if [[ ! -x "$APP_DIR/gom" ]]; then
  echo "Không tìm thấy ứng dụng đã đóng gói tại $APP_DIR" >&2
  exit 1
fi

mkdir -p "$BUILD_DIR"/{BUILD,BUILDROOT,RPMS,SOURCES,SPECS,SRPMS}

cat > "$BUILD_DIR/SPECS/gom.spec" <<EOF
Name:           gom
Version:        $VERSION
Release:        1%{?dist}
Summary:        Lightweight Linux dock for web-based social apps
License:        MIT
AutoReqProv:    no

Requires:       gtk3
Requires:       libnotify
Requires:       nss
Requires:       libXScrnSaver
Requires:       libXtst
Requires:       xdg-utils
Requires:       at-spi2-core
Requires:       libuuid
Requires:       libsecret
Requires:       mesa-libgbm
Requires:       alsa-lib

%description
Gom Zalo, WhatsApp, Telegram, Messenger và các web app khác vào một cửa sổ
Electron nhẹ. Ứng dụng giữ tối đa ba app gần nhất, hỗ trợ chia đôi màn hình,
lưu cookie đăng nhập và chạy nền dưới khay hệ thống.

%prep

%build

%install
rm -rf %{buildroot}
install -d %{buildroot}/opt/Gom
cp -a "$APP_DIR/." %{buildroot}/opt/Gom/
chmod 4755 %{buildroot}/opt/Gom/chrome-sandbox
install -d %{buildroot}/usr/bin
ln -s ../../opt/Gom/gom %{buildroot}/usr/bin/gom
install -d %{buildroot}/usr/share/applications
install -d %{buildroot}/usr/share/icons/hicolor/512x512/apps
install -m 0644 "$ICON" %{buildroot}/usr/share/icons/hicolor/512x512/apps/gom.png
install -d %{buildroot}/usr/share/licenses/gom
install -m 0644 "$ROOT/LICENSE" %{buildroot}/usr/share/licenses/gom/LICENSE

cat > %{buildroot}/usr/share/applications/gom.desktop <<'DESKTOP'
[Desktop Entry]
Name=Gom
Comment=Switch between Zalo, WhatsApp, Telegram, Messenger and other web apps
Exec=gom %U
Terminal=false
Type=Application
Icon=gom
StartupWMClass=gom
Categories=Network;InstantMessaging;Chat;
Keywords=social;chat;zalo;whatsapp;telegram;messenger;split;
DESKTOP
chmod 0644 %{buildroot}/usr/share/applications/gom.desktop

%post
update-desktop-database -q /usr/share/applications 2>/dev/null || :
gtk-update-icon-cache -q -t -f /usr/share/icons/hicolor 2>/dev/null || :

%postun
update-desktop-database -q /usr/share/applications 2>/dev/null || :
gtk-update-icon-cache -q -t -f /usr/share/icons/hicolor 2>/dev/null || :

%files
/opt/Gom
/usr/bin/gom
/usr/share/applications/gom.desktop
/usr/share/icons/hicolor/512x512/apps/gom.png
/usr/share/licenses/gom/LICENSE

%changelog
* Mon Nov 30 2026 Gom <noreply@localhost> - $VERSION-1
- Initial package
EOF

rpmbuild --define "_topdir $BUILD_DIR" -bb "$BUILD_DIR/SPECS/gom.spec"

RPM_FILE="$(find "$BUILD_DIR/RPMS" -type f -name '*.rpm' -print -quit)"
if [[ -z "$RPM_FILE" ]]; then
  echo "rpmbuild không tạo ra file RPM." >&2
  exit 1
fi

mkdir -p "$ROOT/release"
install -m 0644 "$RPM_FILE" "$ROOT/release/Gom-${VERSION}-${ARCH}.rpm"
echo "Đã tạo: release/Gom-${VERSION}-${ARCH}.rpm"

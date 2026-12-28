#!/usr/bin/env bash
# The step every package shares. Produces:
#
#   dist/staging/
#     librenotebook[.exe]          server, web app and Bun in one file
#     librenotebook-window[.exe]   Neutralino's binary, for the desktop window
#     neutralino.config.json       that binary's settings,
#     resources/                   and its icon
#     icon.png                     512×512
#   dist/build.env                 VERSION, TARGET_OS, TARGET_ARCH, …
#
# and for Linux dist/AppDir/, the tree the .deb, .rpm and AppImage contain.
#
# Choose a target with LN_TARGET_OS (linux|macos|windows) and
# LN_TARGET_ARCH (x86_64|aarch64); the default is this machine. No
# dependency has native code, so any machine can build for any other; only
# the packaging tools themselves are tied to a system.
#
# Requires: bun.

set -euo pipefail
cd "$(dirname "$0")/.."

DIST="$PWD/dist"
STAGING="$DIST/staging"
APPDIR="$DIST/AppDir"
VERSION="$(bun -p 'require("./neutralino.config.json").version')"

case "$(uname -s)" in
  Darwin*) HOST_OS=macos ;;
  MINGW* | MSYS* | CYGWIN*) HOST_OS=windows ;;
  *) HOST_OS=linux ;;
esac
case "$(uname -m)" in
  arm64 | aarch64) HOST_ARCH=aarch64 ;;
  *) HOST_ARCH=x86_64 ;;
esac
TARGET_OS="${LN_TARGET_OS:-$HOST_OS}"
TARGET_ARCH="${LN_TARGET_ARCH:-$HOST_ARCH}"

EXE=""
case "$TARGET_OS:$TARGET_ARCH" in
  linux:x86_64) NEU_BIN=neutralino-linux_x64 ;;
  linux:aarch64) NEU_BIN=neutralino-linux_arm64 ;;
  macos:x86_64) NEU_BIN=neutralino-mac_x64 ;;
  macos:aarch64) NEU_BIN=neutralino-mac_arm64 ;;
  windows:x86_64) NEU_BIN=neutralino-win_x64.exe EXE=.exe ;;
  *)
    echo "unsupported target: $TARGET_OS $TARGET_ARCH" >&2
    exit 64
    ;;
esac

echo "==> LibreNotebook $VERSION for $TARGET_OS $TARGET_ARCH"
rm -rf "$STAGING" "$APPDIR"
mkdir -p "$STAGING"

bun run build
bun scripts/compile.ts "$STAGING/librenotebook$EXE" "$TARGET_OS" "$TARGET_ARCH"

if [ ! -e "bin/$NEU_BIN" ]; then
  bunx @neutralinojs/neu update
fi
cp "bin/$NEU_BIN" "$STAGING/librenotebook-window$EXE"
chmod +x "$STAGING"/librenotebook*
cp -r neutralino.config.json resources "$STAGING/"

cp public/icons/icon-512.png "$STAGING/icon.png"

cat > "$DIST/build.env" <<ENV
VERSION=$VERSION
TARGET_OS=$TARGET_OS
TARGET_ARCH=$TARGET_ARCH
ENV

[ "$TARGET_OS" = linux ] || exit 0

# `librenotebook` looks for the other two relative to itself (window.ts).
install -Dm755 "$STAGING/librenotebook" "$APPDIR/usr/bin/librenotebook"
install -Dm755 "$STAGING/librenotebook-window" \
  "$APPDIR/usr/lib/librenotebook/librenotebook-window"
mkdir -p "$APPDIR/usr/share/librenotebook"
cp -r "$STAGING/neutralino.config.json" "$STAGING/resources" \
  "$APPDIR/usr/share/librenotebook/"
install -Dm644 "$STAGING/icon.png" \
  "$APPDIR/usr/share/icons/hicolor/512x512/apps/librenotebook.png"
install -Dm644 public/icons/icon.svg \
  "$APPDIR/usr/share/icons/hicolor/scalable/apps/librenotebook.svg"
mkdir -p "$APPDIR/usr/share/applications"
cat > "$APPDIR/usr/share/applications/librenotebook.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=LibreNotebook
GenericName=AI Notebook
Comment=Ask questions about your own sources
Exec=librenotebook
Icon=librenotebook
Terminal=false
Categories=Office;Education;
StartupWMClass=librenotebook-window
DESKTOP
echo "==> $APPDIR"

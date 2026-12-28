#!/usr/bin/env bash
# dist/LibreNotebook-<version>-<arch>.AppImage. Downloads appimagetool.

set -euo pipefail
cd "$(dirname "$0")/.."
export LN_TARGET_OS=linux
bash scripts/build.sh
. dist/build.env

APPDIR=dist/AppDir
cp "$APPDIR/usr/share/applications/librenotebook.desktop" "$APPDIR/"
cp dist/staging/icon.png "$APPDIR/librenotebook.png"
ln -sf usr/bin/librenotebook "$APPDIR/AppRun"

# The tool runs here; ARCH says what it packs for.
TOOL="dist/appimagetool-$(uname -m)"
if [ ! -x "$TOOL" ]; then
  curl -L --fail --max-time 120 -o "$TOOL" \
    "https://github.com/AppImage/appimagetool/releases/latest/download/appimagetool-$(uname -m).AppImage"
  chmod +x "$TOOL"
fi

OUT="dist/LibreNotebook-$VERSION-$TARGET_ARCH.AppImage"
# Runs without FUSE, which containers don't have. --no-appstream: there's no
# metadata file to check.
ARCH="$TARGET_ARCH" "$TOOL" --appimage-extract-and-run --no-appstream \
  "$APPDIR" "$OUT"
echo "==> $OUT"

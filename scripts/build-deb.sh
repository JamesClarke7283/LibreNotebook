#!/usr/bin/env bash
# dist/librenotebook_<version>_<arch>.deb. Requires dpkg-deb.

set -euo pipefail
cd "$(dirname "$0")/.."
export LN_TARGET_OS=linux
bash scripts/build.sh
. dist/build.env

case "$TARGET_ARCH" in
  x86_64) ARCH=amd64 ;;
  aarch64) ARCH=arm64 ;;
esac

ROOT=dist/deb
rm -rf "$ROOT"
mkdir -p "$ROOT/DEBIAN"
cp -r dist/AppDir/usr "$ROOT/usr"

cat > "$ROOT/DEBIAN/control" <<CONTROL
Package: librenotebook
Version: $VERSION
Section: misc
Priority: optional
Architecture: $ARCH
Installed-Size: $(du -sk "$ROOT/usr" | cut -f1)
Depends: ca-certificates, libgtk-3-0 | libgtk-3-0t64, libwebkit2gtk-4.1-0 | libwebkit2gtk-4.0-37
Recommends: yt-dlp, ffmpeg
Maintainer: LibreNotebook <noreply@librenotebook.local>
Homepage: https://github.com/JamesClarke7283/LibreNotebook
Description: Ask questions about your own sources
 An open-source NotebookLM. Put PDFs, web pages, videos and notes in a
 notebook, ask questions and get answers that cite them, and turn them into
 reports, flashcards, slides, audio and more. Works with local models.
CONTROL

OUT="dist/librenotebook_${VERSION}_${ARCH}.deb"
dpkg-deb --build --root-owner-group "$ROOT" "$OUT"
echo "==> $OUT"

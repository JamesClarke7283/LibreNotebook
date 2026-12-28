#!/usr/bin/env bash
# dist/LibreNotebook-<version>-macos-<arch>.dmg, with LibreNotebook.app and
# a link to Applications to drag it onto.
#
#   LibreNotebook.app/Contents/
#     Info.plist
#     MacOS/librenotebook           server, web app and Bun
#     MacOS/librenotebook-window    Neutralino's binary
#     Resources/                    icon, Neutralino's settings
#
# Not notarised: the first start needs a right-click and Open, or
# `xattr -d com.apple.quarantine LibreNotebook.app`.
#
# Needs a Mac for hdiutil, sips and codesign. Elsewhere genisoimage makes a
# stand-in that's good for looking at, but Apple Silicon won't run it.

set -euo pipefail
cd "$(dirname "$0")/.."
export LN_TARGET_OS=macos
bash scripts/build.sh
. dist/build.env

case "$TARGET_ARCH" in
  x86_64) ARCH=x86_64 ;;
  aarch64) ARCH=arm64 ;;
esac

STAGE=dist/dmg
APP="$STAGE/LibreNotebook.app"
rm -rf "$STAGE"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp dist/staging/librenotebook dist/staging/librenotebook-window \
  "$APP/Contents/MacOS/"
cp -r dist/staging/neutralino.config.json dist/staging/resources \
  "$APP/Contents/Resources/"
if command -v sips >/dev/null; then
  sips -s format icns dist/staging/icon.png \
    --out "$APP/Contents/Resources/icon.icns" >/dev/null
fi

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>LibreNotebook</string>
  <key>CFBundleDisplayName</key><string>LibreNotebook</string>
  <key>CFBundleIdentifier</key><string>js.librenotebook.app</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleExecutable</key><string>librenotebook</string>
  <key>CFBundleIconFile</key><string>icon</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.productivity</string>
  <key>LSArchitecturePriority</key><array><string>$ARCH</string></array>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
PLIST

# Apple Silicon refuses programs without any signature. "-" is the one that
# needs no certificate.
if command -v codesign >/dev/null; then
  xattr -cr "$APP" || true
  codesign --force --deep --sign - "$APP"
fi

ln -s /Applications "$STAGE/Applications"
OUT="dist/LibreNotebook-$VERSION-macos-$ARCH.dmg"
rm -f "$OUT"

if command -v hdiutil >/dev/null; then
  VOLUME="LibreNotebook $VERSION"
  # "Resource busy" now and then on GitHub's Macs, until something lets go.
  for attempt in 1 2 3; do
    hdiutil detach "/Volumes/$VOLUME" -force 2>/dev/null || true
    if hdiutil create -volname "$VOLUME" -srcfolder "$STAGE" -ov \
      -format UDZO "$OUT"; then
      break
    fi
    if [ "$attempt" = 3 ]; then
      echo "build-macos.sh: hdiutil failed three times" >&2
      exit 1
    fi
    sleep 5
  done
elif command -v genisoimage >/dev/null; then
  echo "WARNING: no hdiutil, so this is a disk image, but not a real .dmg" >&2
  genisoimage -quiet -V LibreNotebook -r -udf -o "$OUT" "$STAGE"
else
  echo "build-macos.sh: needs hdiutil, so a Mac" >&2
  exit 1
fi
echo "==> $OUT"

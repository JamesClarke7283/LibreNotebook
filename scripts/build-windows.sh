#!/usr/bin/env bash
# dist/LibreNotebook-Setup-<version>-x86_64.exe, an NSIS installer.
#
# Installs for the current user, so without an administrator, into
# %LOCALAPPDATA%\Programs\LibreNotebook, with shortcuts in the Start menu and
# on the desktop, and an entry in Installed apps.
#
# Requires makensis: `choco install nsis`, or `apt install nsis`; the
# installer can be built on Linux too.

set -euo pipefail
cd "$(dirname "$0")/.."
export LN_TARGET_OS=windows LN_TARGET_ARCH=x86_64
bash scripts/build.sh
. dist/build.env

MAKENSIS=makensis
if ! command -v makensis >/dev/null; then
  MAKENSIS="/c/Program Files (x86)/NSIS/makensis.exe"
  if [ ! -x "$MAKENSIS" ]; then
    echo "build-windows.sh: makensis not found; install NSIS" >&2
    exit 1
  fi
fi

{
  echo "!define VERSION \"$VERSION\""
  cat scripts/installer.nsi
} > dist/installer.nsi
# From dist/, so no path has to be spelled the Windows way.
(cd dist && "$MAKENSIS" -V2 installer.nsi)
echo "==> dist/LibreNotebook-Setup-$VERSION-x86_64.exe"

#!/usr/bin/env bash
# dist/librenotebook-<version>-1.<arch>.rpm. Requires rpmbuild.

set -euo pipefail
cd "$(dirname "$0")/.."
export LN_TARGET_OS=linux
bash scripts/build.sh
. dist/build.env

TOP="$PWD/dist/rpm"
rm -rf "$TOP"
mkdir -p "$TOP/SPECS"

cat > "$TOP/SPECS/librenotebook.spec" <<SPEC
Name:           librenotebook
Version:        $VERSION
Release:        1
Summary:        Ask questions about your own sources
License:        AGPL-3.0-or-later
URL:            https://github.com/JamesClarke7283/LibreNotebook

Requires:       ca-certificates
Requires:       gtk3
Requires:       (webkit2gtk4.1 or webkit2gtk4.0 or libwebkit2gtk-4_1-0)
Recommends:     yt-dlp
# Fedora's own is called ffmpeg-free.
Recommends:     /usr/bin/ffmpeg

# The files are built already. In particular, stripping a compiled Bun
# program cuts off the program.
AutoReqProv:    no
%global debug_package %{nil}
%global _build_id_links none
%global __os_install_post %{nil}

%description
An open-source NotebookLM. Put PDFs, web pages, videos and notes in a
notebook, ask questions and get answers that cite them, and turn them into
reports, flashcards, slides, audio and more. Works with local models.

%install
mkdir -p %{buildroot}
cp -r $PWD/dist/AppDir/usr %{buildroot}/usr

%files
%attr(0755,root,root) /usr/bin/librenotebook
/usr/lib/librenotebook
/usr/share/librenotebook
/usr/share/applications/librenotebook.desktop
/usr/share/icons/hicolor/512x512/apps/librenotebook.png
/usr/share/icons/hicolor/scalable/apps/librenotebook.svg
SPEC

rpmbuild --define "_topdir $TOP" --target "$TARGET_ARCH" \
  -bb "$TOP/SPECS/librenotebook.spec"
cp "$TOP/RPMS/$TARGET_ARCH/"*.rpm dist/
echo "==> dist/librenotebook-$VERSION-1.$TARGET_ARCH.rpm"

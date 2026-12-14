#!/bin/sh
# Packages PasteBox, signs it with the local signing certificate and installs it to /Applications.
# The certificate keeps the signature the same from build to build, so macOS keeps the
# Accessibility permission (an ad hoc signature changes every build, and the permission is lost).
set -e
cd "$(dirname "$0")/.."
IDENTITY="PasteBox Local Signing"
KEYCHAIN="$HOME/Library/Keychains/pastebox-signing.keychain-db"
# The helper is a script inside a string: check it runs before shipping it.
if command -v node >/dev/null 2>&1; then node scripts/check-helper.mjs; fi
nsh package --target macos
if [ -f "$KEYCHAIN" ]; then
  security unlock-keychain -p "" "$KEYCHAIN"
  codesign --force --deep -s "$IDENTITY" --keychain "$KEYCHAIN" .nsh/out/PasteBox.app
else
  echo "warning: $KEYCHAIN not found; the app stays ad hoc signed and will need the Accessibility permission again" >&2
fi
# The crash watcher first, or it would open the app again while it is being replaced.
pkill -f pastebox-watch || true
pkill -f "PasteBox.app/Contents/MacOS" || true
rm -rf /Applications/PasteBox.app
cp -R .nsh/out/PasteBox.app /Applications/
open /Applications/PasteBox.app

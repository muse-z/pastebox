#!/bin/sh
# Publishes a new version of PasteBox as a GitHub release that installed copies update to.
#
#   ./scripts/release.sh 1.2.0 "What changed"
#
# Needs node, gh (logged in to the repo's owner), the update key in
# ~/Library/Application Support/pastebox-signing/update.secret and the local signing keychain.
#
# Sets the version (and the next build number), packages and signs the app with the local
# certificate (so the Accessibility permission survives the update), writes the signed update
# manifest, commits and tags the version, pushes, creates the release and installs it here.
set -e
cd "$(dirname "$0")/.."

VERSION="$1"
NOTES="${2:-PasteBox $1}"
REPO="muse-z/pastebox"
SIGNING="$HOME/Library/Application Support/pastebox-signing"
KEYCHAIN="$HOME/Library/Keychains/pastebox-signing.keychain-db"
IDENTITY="PasteBox Local Signing"

case "$VERSION" in
  [0-9]*.[0-9]*.[0-9]*) ;;
  *) echo "usage: $0 <version, e.g. 1.2.0> [notes]" >&2; exit 1 ;;
esac
[ -f "$SIGNING/update.secret" ] || { echo "missing $SIGNING/update.secret (the update signing key)" >&2; exit 1; }
[ -f "$KEYCHAIN" ] || { echo "missing $KEYCHAIN (the code signing certificate)" >&2; exit 1; }
[ -z "$(git status --porcelain)" ] || { echo "commit or stash your changes first" >&2; exit 1; }
[ "$(git branch --show-current)" = "main" ] || { echo "release from main" >&2; exit 1; }
git rev-parse -q --verify "refs/tags/v$VERSION" >/dev/null && { echo "v$VERSION is already tagged" >&2; exit 1; }

# The version, and a build number one higher.
node -e '
const fs = require("fs");
const j = JSON.parse(fs.readFileSync("nsh.json", "utf8"));
j.version = process.argv[1];
j.build = (j.build ?? 0) + 1;
fs.writeFileSync("nsh.json", JSON.stringify(j, null, 2) + "\n");
' "$VERSION"

node scripts/check-helper.mjs
nsh check
nsh test < /dev/null
nsh package --target macos

security unlock-keychain -p "" "$KEYCHAIN"
codesign --force --deep -s "$IDENTITY" --keychain "$KEYCHAIN" .nsh/out/PasteBox.app
codesign --verify --deep .nsh/out/PasteBox.app

DIST=".nsh/release/$VERSION"
rm -rf "$DIST" && mkdir -p "$DIST"
ARCHIVE="PasteBox-$VERSION-macos-aarch64.tar.gz"
COPYFILE_DISABLE=1 tar -czf "$DIST/$ARCHIVE" -C .nsh/out PasteBox.app
printf '%s\n' "$NOTES" > "$DIST/notes.md"
nsh update-manifest "$DIST/$ARCHIVE" --notes "$DIST/notes.md" \
  --key "$SIGNING/update.secret" \
  --base-url "https://github.com/$REPO/releases/download/v$VERSION" \
  -o "$DIST"

git add nsh.json
git commit -q -m "Release $VERSION"
git tag "v$VERSION"
git -c credential.helper= -c 'credential.helper=!gh auth git-credential' push -q origin main "v$VERSION"
gh release create "v$VERSION" -R "$REPO" --title "PasteBox $VERSION" --notes-file "$DIST/notes.md" \
  "$DIST/$ARCHIVE" "$DIST/latest.json" "$DIST/latest.json.sig"

# This Mac gets it at once (PASTEBOX_SKIP_INSTALL=1 leaves it to the app's own update check).
[ -n "$PASTEBOX_SKIP_INSTALL" ] && { echo "released $VERSION"; exit 0; }
# The crash watcher first, or it would open the app again while it is being replaced.
pkill -f pastebox-watch || true
pkill -f "PasteBox.app/Contents/MacOS" || true
rm -rf /Applications/PasteBox.app
cp -R .nsh/out/PasteBox.app /Applications/
open /Applications/PasteBox.app
echo "released and installed $VERSION"

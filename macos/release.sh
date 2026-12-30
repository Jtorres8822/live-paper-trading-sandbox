#!/bin/bash
# Publishes a GitHub release that running apps pick up with their Update button.
# Bump "version" in package.json first. Needs the GitHub CLI (gh), signed in.
#   GH=/path/to/gh  (default: gh on PATH)
set -euo pipefail
cd "$(dirname "$0")/.."
GH=${GH:-gh}
VERSION=$(node -p "require('./package.json').version")
NOTES=${NOTES:-"Version $VERSION"}
bash macos/build.sh
STAGE=build/update; rm -rf "$STAGE"; mkdir -p "$STAGE/app"
cp server.js research-api.js screener.js package.json "$STAGE/app/"; cp -R public "$STAGE/app/public"
rm -f dist/app-update.zip
(cd "$STAGE" && ditto -c -k --keepParent app ../../dist/app-update.zip)
(cd dist && shasum -a 256 app-update.zip > app-update.zip.sha256)
"$GH" release create "v$VERSION" dist/app-update.zip dist/app-update.zip.sha256 dist/Paper-Trading-Sandbox-mac.zip --title "v$VERSION" --notes "$NOTES"
echo "✓ Released v$VERSION"

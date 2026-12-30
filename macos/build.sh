#!/bin/bash
# Builds "dist/Paper Trading Sandbox.app" (and a .zip of it) from this repository.
#   UPDATE_REPO=owner/repo  GitHub repository the app checks for updates (default: this repo's origin remote)
#   NODE_BIN=/path/to/node  Node binary to bundle (default: the one on PATH)
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT=$(pwd)
NAME="Paper Trading Sandbox"
EXE="PaperTradingSandbox"
VERSION=$(node -p "require('./package.json').version")
SHELL_VERSION=${SHELL_VERSION:-$(cat macos/SHELL_VERSION 2>/dev/null || echo 1.0.0)}
NODE_BIN=${NODE_BIN:-$(command -v node)}
if [ -z "${UPDATE_REPO:-}" ]; then
  UPDATE_REPO=$(git remote get-url origin 2>/dev/null | sed -E 's#(git@github.com:|https://github.com/)##; s#\.git$##' || true)
fi
BUILD="$ROOT/build/mac"; DIST="$ROOT/dist"; APP="$DIST/$NAME.app"
rm -rf "$BUILD" "$APP"; mkdir -p "$BUILD" "$DIST"

echo "› Compiling native shell (universal)"
for arch in x86_64 arm64; do
  swiftc -O -target $arch-apple-macos12.0 -o "$BUILD/$EXE-$arch" macos/Sources/Core.swift macos/Sources/main.swift -framework AppKit -framework WebKit
done
lipo -create -output "$BUILD/$EXE" "$BUILD/$EXE-x86_64" "$BUILD/$EXE-arm64"

echo "› Making icon"
swiftc -O -o "$BUILD/make-icon" macos/make-icon.swift -framework AppKit
"$BUILD/make-icon" "$BUILD/icon.png"
ICONSET="$BUILD/AppIcon.iconset"; mkdir -p "$ICONSET"
for s in 16 32 128 256 512; do
  sips -z $s $s "$BUILD/icon.png" --out "$ICONSET/icon_${s}x${s}.png" >/dev/null
  sips -z $((s*2)) $((s*2)) "$BUILD/icon.png" --out "$ICONSET/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$ICONSET" -o "$BUILD/AppIcon.icns"

echo "› Assembling bundle"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/app"
cp "$BUILD/$EXE" "$APP/Contents/MacOS/$EXE"
cp "$BUILD/AppIcon.icns" "$APP/Contents/Resources/"
cp "$NODE_BIN" "$APP/Contents/Resources/node"
cp server.js research-api.js screener.js package.json "$APP/Contents/Resources/app/"
cp -R public "$APP/Contents/Resources/app/public"
date +%s > "$APP/Contents/Resources/app/BUILD"
cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>$NAME</string>
  <key>CFBundleDisplayName</key><string>$NAME</string>
  <key>CFBundleIdentifier</key><string>app.papertradingsandbox.mac</string>
  <key>CFBundleExecutable</key><string>$EXE</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$SHELL_VERSION</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.finance</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
  <key>PTSUpdateRepo</key><string>${UPDATE_REPO}</string>
</dict></plist>
PLIST

echo "› Signing (ad-hoc)"
codesign --force --sign - "$APP/Contents/Resources/node"
codesign --force --deep --sign - "$APP"
codesign --verify --deep --strict "$APP"

echo "› Zipping"
rm -f "$DIST/Paper-Trading-Sandbox-mac.zip"
ditto -c -k --keepParent "$APP" "$DIST/Paper-Trading-Sandbox-mac.zip"
echo "✓ Built $APP (app $SHELL_VERSION, code $VERSION, updates from: ${UPDATE_REPO:-not configured})"

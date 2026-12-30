#!/bin/bash
# Builds the app, then runs the updater against local test releases in a throwaway folder.
#   FEED=http://127.0.0.1:8899  (a folder served with latest.json, latest-bad.json, latest-broken.json)
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p build/mac
swiftc -O -o build/mac/updater-test macos/Sources/Core.swift macos/Tests/main.swift
TMP=$(mktemp -d)
PTS_SUPPORT="$TMP" PTS_RESOURCES="$(pwd)/dist/Paper Trading Sandbox.app/Contents/Resources" FEED=${FEED:-http://127.0.0.1:8899} build/mac/updater-test
rm -rf "$TMP"

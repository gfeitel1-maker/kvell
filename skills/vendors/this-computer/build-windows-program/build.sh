#!/bin/sh
# Builds Kvell.exe: Kvell on one computer as one Windows program (DESK-7).
# Usage: build.sh <official node for this Mac> <node.exe for Windows> <output folder>
# Both Node files must be the same version, checked against nodejs.org's SHASUMS256.txt (SKILL.md, step 2).
set -eu
BUILDER="$1"; WINDOWS="$2"; OUT="$3"
[ "$("$BUILDER" -v)" = "$(node -v)" ] || { echo "The builder's Node version must match this checkout's: $(node -v)"; exit 1; }
cd "$(dirname "$0")/../../../.."
npm run -s desktop:build
mkdir -p "$OUT"
CONFIG="$OUT/sea.json"
cat > "$CONFIG" <<JSON
{ "main": "desktop/dist/server.cjs", "output": "$OUT/Kvell.exe", "executable": "$WINDOWS",
  "disableExperimentalSEAWarning": true, "useCodeCache": false, "useSnapshot": false,
  "assets": { "index.html": "desktop/dist/index.html", "app.js": "desktop/dist/app.js" } }
JSON
"$BUILDER" --build-sea "$CONFIG"
rm "$CONFIG"
ls -l "$OUT/Kvell.exe"

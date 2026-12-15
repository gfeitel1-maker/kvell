#!/bin/sh
# Packs Kvell on one computer into one program (DESK-7): Kvell.exe when given Node for Windows.
# Usage: build.sh <official node for this computer> <the node to pack> <the program to write>
# Both Node files must be this checkout's version, checked against nodejs.org's SHASUMS256.txt (SKILL.md, step 2).
set -eu
here() { (cd "$(dirname "$1")" && printf '%s/%s' "$(pwd)" "$(basename "$1")"); }
BUILDER=$(here "$1"); PACKED=$(here "$2"); OUT=$(here "$3")
cd "$(dirname "$0")/../../.."
[ "$("$BUILDER" -v)" = "$(node -v)" ] || { echo "The builder's Node must be this checkout's version, $(node -v)."; exit 1; }
npm run -s windows:build
CONFIG=$(mktemp)
trap 'rm -f "$CONFIG"' EXIT
"$BUILDER" -e 'const [main, packed, out, file] = process.argv.slice(1); require("fs").writeFileSync(file, JSON.stringify({ main, executable: packed, output: out, disableExperimentalSEAWarning: true, useCodeCache: false, useSnapshot: false, assets: { "index.html": "windows/dist/index.html", "app.js": "windows/dist/app.js", "kvellRules.wasm": "windows/dist/kvellRules.wasm", "kvell-mark.svg": "windows/dist/kvell-mark.svg", "kvell.ico": "windows/dist/kvell.ico" } }));' windows/dist/server.cjs "$PACKED" "$OUT" "$CONFIG"
"$BUILDER" --build-sea "$CONFIG"
ls -l "$OUT"

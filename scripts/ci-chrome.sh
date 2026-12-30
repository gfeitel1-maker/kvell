set -eu
version="$(sed 's#^.*/##' skills/test/screen-check/approved/chrome-version.txt)"
if ! printf '%s' "$version" | grep -Eq '^[0-9]+(\.[0-9]+){3}$'; then echo "Not a Chrome version: $version"; exit 1; fi
out="$(node_modules/.bin/browsers install "chrome@$version" --path "$RUNNER_TEMP/chrome")"
echo "$out"
chrome="$(printf '%s\n' "$out" | tail -n 1 | cut -d' ' -f2-)"
test -x "$chrome"
echo "KVELL_CHROME=$chrome" >> "$GITHUB_ENV"

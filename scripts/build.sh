#!/usr/bin/env bash
# Builds the three versions and puts them, with the launcher page, in dist/:
#   dist/index.html        the version chooser (launcher/)
#   dist/original/         the faithful port
#   dist/v2/               the reworked port
#   dist/city-of-light/    the remake
# Usage: scripts/build.sh [--test]   (--test also runs each version's tests)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSIONS="original v2 city-of-light"

rm -rf "$ROOT/dist"
mkdir -p "$ROOT/dist"
for version in $VERSIONS; do
  echo "[+] $version"
  cd "$ROOT/$version"
  [ -d node_modules ] || npm ci
  if [ "${1:-}" = "--test" ]; then npm test; fi
  npm run build
  cp -r dist "$ROOT/dist/$version"
done
cp -r "$ROOT/launcher/." "$ROOT/dist/"
if [ "${1:-}" = "--test" ]; then node --test "$ROOT/server/test/"; fi
echo "[+] dist/ ready"

#!/usr/bin/env bash
# Runs the browser smoke test against a running game (default: the k3s service).
# Uses the local mimamo-devbox image (Playwright + Chromium) and Mimamo's
# Playwright package, read-only: nothing is installed.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
URL="${1:-http://127.0.0.1:20000/}"
exec docker run --rm --network host --ipc=host -u "$(id -u):$(id -g)" -e HOME=/tmp \
  -v "$HERE/smoke.mjs":/work/smoke.mjs:ro -v /home/michael/mimamo/e2e/node_modules:/work/node_modules:ro -w /work \
  --label gx10.ttl=15m --label gx10.owner=geometric-defense-e2e \
  mimamo-devbox:latest node /work/smoke.mjs "$URL"

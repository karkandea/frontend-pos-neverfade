#!/usr/bin/env bash
set -euo pipefail

echo "=== NODE / NPM ==="
node --version
npm --version

echo "=== INSTALL ==="
npm ci --no-audit --no-fund

echo "=== BUILD ==="
npm run build

echo "=== LINT ==="
npm run lint

echo "=== PLAYWRIGHT CHROMIUM ==="
npx playwright install --with-deps chromium

echo "=== START LOCAL FRONTEND FIXTURE ==="
VITE_API_URL=http://127.0.0.1:9999 npm run dev -- --host 127.0.0.1 --port 5273 --strictPort > /tmp/neverfade-buildkite-vite.log 2>&1 &
VITE_PID=$!
cleanup() {
  kill "$VITE_PID" >/dev/null 2>&1 || true
}
trap cleanup EXIT

ready=0
for attempt in $(seq 1 60); do
  if curl --fail --silent http://127.0.0.1:5273/login >/dev/null; then
    ready=1
    break
  fi
  sleep 1
done
if [ "$ready" -ne 1 ]; then
  cat /tmp/neverfade-buildkite-vite.log
  exit 1
fi

echo "=== PHASE 3 CONTRACT E2E ==="
npx playwright test \
  tests/e2e/absensi-contract.spec.ts \
  tests/e2e/platform-control-plane.spec.ts \
  tests/e2e/fashion-retail.spec.ts \
  tests/e2e/retail-returns.spec.ts \
  --project="Desktop Chromium"

echo "=== TABLET RETAIL CONTRACT E2E ==="
npx playwright test \
  tests/e2e/fashion-retail.spec.ts \
  tests/e2e/retail-returns.spec.ts \
  --project="Tablet Chromium"

echo "=== FRONTEND HOSTED CI PASSED ==="

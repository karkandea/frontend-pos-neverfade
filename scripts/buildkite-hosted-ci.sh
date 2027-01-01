#!/usr/bin/env bash
set -euo pipefail

echo "=== NODE / NPM ==="
node --version
npm --version

echo "=== INSTALL ==="
npm ci --no-audit --no-fund

echo "=== BUILD ==="
VITE_S2_CASH_CHECKOUT=enabled VITE_API_URL="" npm run build

echo "=== LINT ==="
npm run lint

echo "=== PLAYWRIGHT CHROMIUM ==="
npx playwright install --with-deps chromium

echo "=== START LOCAL FRONTEND FIXTURE ==="
export PLAYWRIGHT_BASE_URL=http://127.0.0.1:5273
VITE_UAT_HELPER_ENABLED=false VITE_API_URL=http://127.0.0.1:9999 VITE_S2_CASH_CHECKOUT=disabled ./node_modules/.bin/vite --host 127.0.0.1 --port 5273 --strictPort > /tmp/neverfade-buildkite-vite.log 2>&1 &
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
  tests/e2e/salon-booking-contract.spec.ts \
  tests/e2e/setup-settings-ux.spec.ts \
  --project="Desktop Chromium"

mkdir -p ci-baseline/desktop
mv playwright-report ci-baseline/desktop/
if [ -d test-results ]; then mv test-results ci-baseline/desktop/; fi
echo "=== TABLET RETAIL AND SALON CONTRACT E2E ==="
npx playwright test \
  tests/e2e/fashion-retail.spec.ts \
  tests/e2e/retail-returns.spec.ts \
  tests/e2e/salon-booking-contract.spec.ts \
  tests/e2e/setup-settings-ux.spec.ts \
  --project="Tablet Chromium"

echo "=== PRESERVE BASELINE BROWSER REPORT ==="
mkdir -p ci-baseline/tablet
mv playwright-report ci-baseline/tablet/
if [ -d test-results ]; then mv test-results ci-baseline/tablet/; fi
echo "=== MOBILE SETUP AND SETTINGS UX ==="
npx playwright test tests/e2e/setup-settings-ux.spec.ts --project="Mobile Chromium"
mkdir -p ci-baseline/mobile-setup
mv playwright-report ci-baseline/mobile-setup/
if [ -d test-results ]; then mv test-results ci-baseline/mobile-setup/; fi
cleanup
wait "$VITE_PID" || true
echo "=== RELEASE ARTIFACT S2 CASH / PRICE-APPROVAL REGRESSION ==="
./node_modules/.bin/vite preview --host 127.0.0.1 --port 5273 --strictPort > /tmp/neverfade-buildkite-vite-optin.log 2>&1 &
VITE_PID=$!
ready=0
for attempt in $(seq 1 60); do
  if curl --fail --silent http://127.0.0.1:5273/login >/dev/null; then
    ready=1
    break
  fi
  sleep 1
done
if [ "$ready" -ne 1 ]; then
  cat /tmp/neverfade-buildkite-vite-optin.log
  exit 1
fi
NF_S2_CASH_OPTIN_SMOKE=1 npx playwright test \
  tests/e2e/sprint2-cash-optin.spec.ts \
  tests/e2e/s2-price-approval.spec.ts \
  --project="Desktop Chromium"
if [ "${VITE_UAT_HELPER_ENABLED:-false}" = "true" ]; then
  mkdir -p ci-baseline/optin
  mv playwright-report ci-baseline/optin/
  if [ -d test-results ]; then mv test-results ci-baseline/optin/; fi
  echo "=== UAT HELPER / EXACT RELEASE ARTIFACT ==="
  npx playwright test tests/e2e/uat-credential-helper.spec.ts \
    --project="Desktop Chromium" --project="Tablet Chromium" --project="Mobile Chromium"
fi
echo "=== FRONTEND HOSTED CI PASSED ==="

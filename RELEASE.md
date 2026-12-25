# v0.0.1 · 2026-12-25

The first [GitHub source release](https://github.com/iamgerwin/facebook-marketplace-monitor/releases/tag/v0.0.1) is distributed under the [MIT License](LICENSE). The CLI, `package.json` and lockfile identify `0.0.1`. Installation uses Git and `npm ci`; npm publication is disabled.

## Release notes

Watch configurable Marketplace searches from a standalone Node process or cron. Preview matches as JSON, establish a silent baseline and send a capped Discord digest. Each accepted message updates local history. Failed watches let healthy searches deliver, and a separate health channel and external heartbeat can surface missed scans.

Requires Node 22.13+, Playwright's matching Chromium and owner sign-in. Ubuntu 24.04 is the CI target. Missing configuration stops the scan. The cron wrapper requires a verified history file, owner-only shell settings and an HTTPS heartbeat. Check [migration notes](MIGRATION.md) before changing a running schedule.

**Known limits:** English UI detection and card extraction depend on Facebook markup. Network ambiguity or a crash between Discord acceptance and local persistence can duplicate a delivery. History grows indefinitely. The [scorecard](SCORECARD.md) separates offline results from outstanding live checks.

## Verify from a clean checkout

Clone the tag in a fresh directory with no profile, secrets or state:

```sh
git clone --branch v0.0.1 https://github.com/iamgerwin/facebook-marketplace-monitor.git
cd facebook-marketplace-monitor
node -v
npm ci
npx playwright install chromium
node src/marketplaceMonitor.js --version
node src/marketplaceMonitor.js --check-config --config watchers.example.json --json
npm run test:coverage
npm audit --omit=dev
git status --short
```

Expect `0.0.1`, a valid three-watch example, passing tests and coverage thresholds, and a clean tree. On fresh Ubuntu use `npx playwright install --with-deps chromium`. Dependency installation and audit use the registry; tests use local fixtures. Review any advisories before approving a release.

## Deployment and rollback

1. Confirm the account owner, notification destination, independent pager and soak window.
2. Complete supervised [VPS smoke checks](deploy/README.md#separate-live-smoke-test). Preserve the old production writer during testing. Update the scorecard with evidence and keep issue #3 open for the operational handoff.
3. Deploy the verified tag using the [deployment guide](deploy/README.md). Follow the [single-writer cutover](MIGRATION.md#cutover-gates-operator-sign-off-required). For this first release the rollback target is the preserved legacy scheduler: stop the VPS writer, reconcile accepted IDs, verify credentials and only then resume the former schedule.

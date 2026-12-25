# Preparing v0.0.1

**Status: unreleased.** This is the first planned GitHub source release. The CLI, `package.json` and lockfile identify `0.0.1`. The project is private to npm (`"private": true`); installation uses Git and `npm ci`. No public license grant has been chosen. The prior `1.0.0` metadata had no matching release tag.

## Draft release notes

Watch configurable Marketplace searches from a standalone Node process or cron. Preview matches as JSON, establish a silent baseline and send a capped Discord digest. Each accepted message updates local history. Failed watches let healthy searches deliver, and a separate health channel and external heartbeat can surface missed scans.

Requires Node 22.13+, Playwright's matching Chromium and owner sign-in. Ubuntu 24.04 is the CI target. Missing configuration stops the scan. The cron wrapper requires a verified history file, owner-only shell settings and an HTTPS heartbeat. Check [migration notes](MIGRATION.md) before changing a running schedule.

**Known limits:** English UI detection and card extraction depend on Facebook markup. Network ambiguity or a crash between Discord acceptance and local persistence can duplicate a delivery. History grows indefinitely. The [scorecard](SCORECARD.md) separates offline results from outstanding live checks.

## Rehearse from a clean checkout

Check out the reviewed commit in a fresh directory with no profile, secrets or state. For PR review, `gh pr checkout 4` selects the candidate after cloning the repository. Run from its root:

```sh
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

## Approval and publication

1. Resolve licensing with the owner. Keep `UNLICENSED` unless the owner authorizes another choice. Confirm the intended tag, account owner, notification destination, independent pager and soak window.
2. Complete supervised [VPS smoke checks](deploy/README.md#separate-live-smoke-test). Preserve the old production writer. Update the scorecard with evidence, review the final diff for private data and record the release date in the changelog.
3. After human approval and merge, verify CI on the exact `main` commit. Repeat the clean-checkout rehearsal on that SHA. Confirm `v0.0.1` is unused. Create an annotated tag on that SHA and push only that tag. Never move an existing release tag.
4. Verify tag CI, including the CLI version check. Publish GitHub release notes from the draft above with links to the tagged guides. Keep issue #3 open for the operational handoff.
5. Deploy the verified tag using the [deployment guide](deploy/README.md). Follow the [single-writer cutover](MIGRATION.md#cutover-gates-operator-sign-off-required). For this first release the rollback target is the preserved legacy scheduler: stop the VPS writer, reconcile accepted IDs, verify credentials and only then resume the former schedule.

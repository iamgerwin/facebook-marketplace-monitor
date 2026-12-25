# 0.0.1 confidence and effectiveness scorecard

**2026-12-25 · [PR #4](https://github.com/iamgerwin/facebook-marketplace-monitor/pull/4) · [Issue #3](https://github.com/iamgerwin/facebook-marketplace-monitor/issues/3)**

**High confidence in the offline scan and delivery rules. Limited confidence in live operation until the VPS checks pass.** The release is ready for supervised testing. Keep the old schedule and credentials available for a coordinated handoff.

## Measurements

| Evidence | Before third review | v0.0.1 | Interpretation |
| --- | ---: | ---: | --- |
| Offline tests | 24/24 | 36/36 | Includes real Node subprocesses, Chromium and the shell wrapper with intercepted network calls |
| Source lines | 79.48% | 86.29% | CI floor 80% |
| Branches | 78.71% | 89.92% | CI floor 75% |
| Functions | 81.16% | 90.14% | CI floor 80% |
| CLI branches | 37.14% | 56.67% | Remaining uncertainty includes interactive and long-running control flow |
| Previously selected listings accepted | 137/137 | 820/820 | Expanded from the latest 30 snapshots to all 178 compatible daily snapshots |
| State migration | 500/500 | 500/500 | Exact set equality of unique IDs before and after conversion |
| Labeled example filter cases | — | 16/16 | Eight expected matches, eight expected exclusions; zero classification errors in this small fixture |

Baseline: `dbd31f7`. Run `npm ci`, `npx playwright install chromium` and `npm run test:coverage` with Node 22 (local measurement: 22.23.2). Node's V8 report covers `src/**/*.js`. It cannot observe code executed inside Chromium, including the `evaluateAll` callback in `extraction.js`. [Browser fixtures](test/cards.test.js) check those outputs. Coverage can vary with the Node version and subprocess instrumentation.

Historical method: use the private four-watch config and each `fbm-scan-results-YYYY-MM-DD.json` snapshot's `results.all` rows. Map `price` to `amount`, apply `matchesWatch` for each of the four shared rule sets, and count distinct accepted IDs. All 820 distinct IDs passed all four sets. One older file used a different schema and was excluded. The snapshots preserve selected rows only. They cannot establish live precision, missed-listing rate, ranking parity, DOM accuracy or receipt by Discord. The labeled test uses the public example and synthetic inputs.

## Issue evidence: 27/36 points

All 18 gaps have a disposition. Each earns **2** for a demonstrated repository behavior with automated evidence, **1** for implemented or documented work with an essential verification or owner decision outstanding, **0** for an unaddressed gap. Nine gaps earned 2 and nine earned 1. This equally weighted review score measures evidence, not a probability of success. A single outstanding cutover requirement can block deployment.

| # | Capability | Points | Evidence or next check |
| --- | --- | ---: | --- |
| 1 | Production watches | 1 | Four validated; verify live regions and account radius |
| 2 | Missing config | 2 | CLI exits 5 without fallback |
| 3 | Headless-host login | 1 | Rehearse SSH X11 and owner verification on the VPS |
| 4 | Session continuity | 1 | Session and cooldown tests pass; restore a stopped profile on another host |
| 5 | Health and dead-man alerts | 1 | Simulated failures and recovery pass; confirm real independent paging |
| 6 | Digest and burst control | 2 | Cap, quiet cycles, overflow, failed post and atomic baseline tests |
| 7 | Deployment | 1 | Wrapper runs in tests; observe the real cron job and rotation |
| 8 | Migration | 1 | Import rehearsal passed; final sync, rollback rehearsal and soak remain |
| 9 | Mutual exclusion | 2 | Contention and process-kill tests |
| 10 | Watch isolation | 2 | Middle failure and checkpoint tests preserve earlier deliveries |
| 11 | Seen persistence | 2 | SIGTERM during webhook response preserves the accepted digest |
| 12 | Pacing and backoff | 2 | Bounded retries, checkpoint priority and persisted cooldown tests |
| 13 | Discord delivery | 2 | Mocked threads, rejection deferral, retries, limits and disabled mentions |
| 14 | Search depth | 1 | Late cards, history stop and card cap tested; compare live URL filters |
| 15 | Extraction | 1 | Synthetic cards pass; compare with authenticated live markup |
| 16 | CLI | 2 | JSON results, exit codes, dry run, config, version and import checks |
| 17 | CI | 2 | Ubuntu 24.04, Chromium and source coverage checks on PRs and main |
| 18 | Release hygiene | 1 | Version aligned and [MIT license](LICENSE) added; production deployment by tag remains pending |

## What would raise confidence

Use the [live procedure](deploy/README.md#separate-live-smoke-test) with isolated test state. Record expected and completed scans, checked cards by watch, false positives, missed eligible IDs, duplicate delivered IDs, time to failure notification and time to recovery. Include a missed heartbeat with the host unavailable. Record only aggregate counts and timestamps here. The [migration gates](MIGRATION.md#cutover-gates-operator-sign-off-required) require owner sign-off, a verified restore and an agreed soak without missed scans, duplicate alerts or silent failures.

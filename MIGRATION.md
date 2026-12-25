# OpenClaw migration record — issue #3

**Keep the source machine and scheduler intact until handoff.** This is a port and rehearsal record, not authorization to deploy, rotate credentials or erase the source. The private config and state live outside Git.

## Source evidence (2026-12-25)

Paths below are relative to `~/.openclaw/workspace/`. The user's crontab calls `scripts/fbm-cron-runner.sh` at `0 */3 * * *` local time (UTC+08:00), without quiet hours or an explicit overlap guard. It runs `scripts/fb-marketplace-scraper.js` directly. Optional AI summarization is off. No model prompt, skill or agent participates in that path. No other script in that directory was found referencing the seen file. Verify other account users and schedules separately before retirement.

- Four newest-first Manila searches, including **two distinct laptop searches**. The example's first two queries match, but its filters and third query differ. No URL radius, condition, age, price or local location restriction. Account radius unknown. All four searches use the same OR of phone models and MacBook + chip groups, literal substring exclusions and a PHP 5,000 minimum when price is known. RAM is advisory. The six-character minimum is redundant for these groups. Private `titleGroups`, `substring`, `ramOptions`, `allowUnknownPrice` and exclusions reproduce these rules. Extraction now recognizes free items as zero and skips sold/pending; review differences live.
- Deduplicate by ID, preserve search order and result order, take the first five globally. No price, quality or model ranking. Only those five were added to history, including on **failed sends**. Keep overflow eligible. Legacy history was a rolling 500 IDs. The port retains IDs indefinitely to avoid repeated alerts. New IDs qualify; price changes on the same ID stay silent.
- One bot destination, no explicit thread. An embedded bot credential needs owner-managed rotation; **never copy the scraper into a deployment or a ticket**. Provision an incoming webhook for the confirmed channel through a secret manager. Confirm bot replacement with the owner. The original always attempted a digest, even on empty runs. The port uses `digest`, `postEmpty` and a global cap of five. It reports readable cards across watches before cross-watch deduplication; legacy counts were unique. Empty failed runs now raise health alerts.
- `memory/fbm-cron.log`: 285 run headers. Of the latest 56, 53 exited zero, **17 exited zero despite a scrape failure**, and two reported zero unique cards. Median elapsed time from logged start/end clock pairs was about 107 seconds; 183 of 186 recorded search counts were 24, three were zero. No explicit “session expired” line found. Six Discord send failures in the full log also exited zero. Check `memory/fbm-discord-errors.log` privately. Logs may contain private payloads. `memory/fbm-scan-results-YYYY-MM-DD.json` overwrites the previous snapshot for that UTC day. The last three snapshots showed 0/0, 90/2 and 94/5 unique cards/new deals; these are snapshots, not delivery receipts.
- macOS arm64, Playwright 1.58.2 (bundled Chromium 145), headless, 1280×800, explicit Chrome 122 Mac user agent, no explicit browser locale, proxy or time zone; digest time Asia/Manila. `scripts/fb-cookies-export.js` references the default Arc profile; the scheduled browser injects `memory/fb-cookies.json` into an ephemeral context. There is **no persistent monitor profile to transfer**. Leave personal browser data and cookie exports behind. Use an owner-led fresh login. No legacy launch switches or UA spoofing are needed for the port.

## Import rehearsal and final sync

The rehearsal copied `memory/fbm-seen-listings.json` unchanged (mtime 2026-12-25 10:00:21 UTC, `{seen: string[], lastRun: ...}`) to a private migration folder. Byte comparison passed. `readSeen` → `writeSeen` → `readSeen` preserved all 500 distinct IDs. No converter required. `loadConfig` validated the four private watches. The [expanded replay](SCORECARD.md) accepted 820/820 distinct historical selections from 178 compatible snapshots. This checks historical positives only; rejected cards and DOM were not saved.

**This snapshot will age.** The owner holds the private directory location. Copy `watchers.json` and the verified `watchers-seen.json` together into `~/.config/marketplace/` via encrypted transfer. The private `stateFile` is relative to that config. With no override, the destination is `<repo>/.marketplace/<config-basename>-seen.json`.

After stopping the old writer, repeat with a fresh timestamped backup. Run from the repo, with a **new** destination; the first normalization drops metadata. Never publish the input or output. Invalid entries, numeric IDs and keyed maps require review. A missing file otherwise means an empty history.

```sh
umask 077
mkdir -m 700 "$HOME/final-marketplace-export"
cp -p "$HOME/.openclaw/workspace/memory/fbm-seen-listings.json" "$HOME/final-marketplace-export/original.json"
chmod 600 "$HOME/final-marketplace-export/original.json"
node - "$HOME/final-marketplace-export" <<'NODE'
const fs = require('node:fs');
const assert = require('node:assert/strict');
const {readSeen, writeSeen} = require('./src/utils/fileUtils');
const source = process.argv[2] + '/original.json';
const dest = process.argv[2] + '/watchers-seen.json';
assert(fs.existsSync(source) && !fs.existsSync(dest));
const ids = readSeen(source);
assert(ids.size > 0);
writeSeen(dest, ids);
assert.deepEqual(readSeen(dest), ids);
console.log('Unique IDs:', ids.size);
NODE
```

## Cutover gates (operator sign-off required)

- [ ] Confirm the private watch file, account radius, server/channel, account owner, 2FA/recovery, sharing and restriction risk privately. Back up the old job and logs encrypted; restrict access and rotate the exposed bot token with a coordinated handoff. Never put bot tokens into webhook variables.
- [ ] Provision Linux and restore private files. Complete [session, region, live card, failure, independent paging and cron checks](deploy/README.md). Verify the destination ID count after transfer with `readSeen`. Compare several cycles using **only a test channel and separate state** on the VPS. Record differences and approve the soak window.
- [ ] Pause test runs. Disable the old cron entry, wait for the last process, take the final backup above, sync and verify it again. Archive test state separately. Run `node src/marketplaceMonitor.js --config "$WATCH_CONFIG" --check-config --require-state --json` on the destination and compare `seen` to the final export count. Only now switch the new host to production secrets and enable its schedule. Never allow two production writers.
- [ ] Track expected vs actual scans, accepted digests, missed IDs, duplicates and alerts through the agreed soak. To roll back, stop the VPS first. Reconcile new accepted IDs into the legacy `{seen,lastRun}` format with an offline backup, verify the bot credential/session and only then restart the source. Alternatively pin the prior compatible VPS release.
- [ ] Demonstrate backup restoration on another host. After sign-off, sign out the old Facebook session in account settings, revoke remaining obsolete Discord access, securely retire old state, profiles and secrets per the host's encrypted-storage procedure. Do not erase shared profiles or unrelated jobs.

## Issue coverage and decision log

| Gaps | Implementation / boundary |
| --- | --- |
| 1–2 | Private validated config above; [schema](src/utils/watchConfig.js) fails closed. Live region checks require owner session. |
| 3–4 | [Browser](src/browser.js), [X11 and backup runbook](deploy/README.md); actual remote login and restore are operator gates. Personal profile transfer excluded for privacy. |
| 5–6 | [Health and heartbeat](src/utils/operations.js), [selection and delivery](src/scan.js). External check must be provisioned independently to detect host loss. |
| 7–8 | [Cron package](deploy/) and this checklist. Systemd and containers excluded to keep a single scheduler matching the source. |
| 9–12 | SQLite locks, isolated failures, per-message writes, graceful scan interruption, bounded retries, jitter and cooldown. Local filesystem required. |
| 13 | [Discord](src/utils/notifications.js) supports threads and test posts. Per-watch routing excluded because one ordered digest has one destination. |
| 14–15 | [Bounded reading](src/browser.js), [extraction](src/utils/extraction.js) and [synthetic fixtures](test/cards.test.js). Snapshots contain parsed text, not DOM. Real markup and URL filter comparison pending live verification; keep filtering local to preserve unknown-price rules. |
| 16–17 | [CLI](README.md#command-interface), [agent guide](AGENTS.md), [offline CI](.github/workflows/unit-tests.yml). |
| 18 | [Changelog](CHANGELOG.md), engines, ignored private files and [0.0.1 release procedure](RELEASE.md). No license grant inferred. Owner selects license and tags the reviewed cutover commit after approval. |

Owner questions in #3: **1–4** private four-watch export and rules above; account radius unverified. **5–9** owner must confirm account type, recovery contact, response time, IP region and sign-in risk; no reliable expiry frequency; fresh login proposed. **10–15** bot, one channel, ordered global five, deferred overflow, empty digest and ID policy above; confirm webhook replacement. **16–17** local three-hour cron and state paths above; audit other users before shutdown. **18–22** confirm VPS specs, secret store, pager recipient, downtime budget, cutover date and soak duration. Cron recommended; external check provider is an example. **23** owner decision pending. These deployment and legal decisions remain open; keep #3 open through verification.

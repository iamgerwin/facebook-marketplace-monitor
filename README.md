# Facebook Marketplace Monitor

Watch Facebook Marketplace for specific items. Define searches in `watchers.json`, filter by title, price, and location, and get console alerts for listings you haven't seen. Discord alerts and scheduled scans are optional.

**[v0.0.1](https://github.com/iamgerwin/facebook-marketplace-monitor/releases/tag/v0.0.1)** · [MIT License](LICENSE) · [Release notes](RELEASE.md) · [Confidence and coverage scorecard](SCORECARD.md) · [Changelog](CHANGELOG.md) · [Linux deployment](deploy/README.md) · [OpenClaw migration](MIGRATION.md)

## Requirements

- **Node.js 22.13 or newer** (built-in SQLite), with npm, and **Git** to clone the repo. GitHub CLI is optional.
- **Playwright's Chromium browser**, installed below. You'll need a graphical browser session and an interactive terminal for the initial sign-in. After that, scans run headless by default.
- **A signed-in Facebook account with Marketplace access.** Public results alone fail the session check. The account owner must complete sign-in and verification in Chromium.

No Facebook API key, browser extension, cookie export, or Discord account is required for console alerts.

## First scan

1. **Clone the repo and install the dependencies.**

   ```bash
   git clone --branch v0.0.1 https://github.com/iamgerwin/facebook-marketplace-monitor.git
   cd facebook-marketplace-monitor
   npm ci
   node src/marketplaceMonitor.js --version
   npx playwright install chromium
   ```

   On Linux, if Playwright reports missing system libraries, run `npx playwright install --with-deps chromium` instead. Installing system packages may require administrator access.

2. **Choose what to watch.** In a fresh checkout, use `cp -n watchers.example.json watchers.json`. Edit the example searches, region, locale and time zone. Start broad, then add [filters](#watch-a-specific-item). The example uses a single digest, five matches overall, deferred overflow and no post on quiet scans. Validate offline before sign-in:

   ```sh
   node src/marketplaceMonitor.js --config watchers.json --check-config --json
   ```

3. **Sign in to Facebook.** Run `npm run login`, sign in directly in the Chromium window, and complete any verification Facebook asks for. Confirm you can open Marketplace before pressing Enter in the terminal. The browser closes and saves its session locally in `user_data_dir/`. Run scheduled scans from the same checkout under a user that can access that profile. Keep the profile private; don't share your Facebook password, verification codes, or cookies.

4. **Verify the session and preview.**

   ```bash
   npm run session -- --config watchers.json
   node src/marketplaceMonitor.js --config watchers.json --dry-run --json
   ```

   Inspect the counts and selected cards. Use `npm run scan` for actual alerts or `npm start -- --baseline` to record **all** current matches silently. A regular first scan treats all matches as new. Console-only scans also record delivery, so use a dry run for previews.

Use `npm start` to repeat successful scans at `intervalMinutes` (default 10); errors exit for supervisor intervention. A missing config fails closed. Pass `--config /path/to/watchers-bike.json` after npm's `--` to override `watchers.json`. See [Linux setup and live checks](deploy/README.md) and the [migration record](MIGRATION.md).

## Setup with an AI assistant

1. Give the assistant the item names or models, Marketplace area, and any budget, required terms, or exclusions. Ask it to create or update `watchers.json` using the example below and preserve your existing watches unless you want them replaced.
2. The assistant can install the repo and prepare the config. When sign-in or verification is needed, it should hand off `npm run login` to you in an interactive terminal and wait for confirmation. Enter credentials only in Facebook's browser window.
3. After sign-in, preview with `node src/marketplaceMonitor.js --config watchers.json --dry-run --json`. Add `--headed` for visual checks. Agree on a baseline or first delivery before writing state. See [AGENTS.md](AGENTS.md) for the handoff and safety checks.

## Watch a specific item

```json
{
  "intervalMinutes": 180,
  "watches": [
    {
      "name": "Gravel bike under PHP 25000",
      "region": "manila",
      "query": "gravel bike",
      "includeAll": ["gravel"],
      "exclude": ["frame only", "wanted", "installment"],
      "locations": ["Quezon City", "Marikina"],
      "minPrice": 3000,
      "maxPrice": 25000,
      "maxNew": 5
    }
  ]
}
```

| Field | What it does |
| --- | --- |
| `query` | Required. Text entered in Marketplace search. Keep it broad enough to catch seller wording. |
| `name` | Optional label for selected items and individual Discord posts. Defaults to `query`. Logs identify watches by position. |
| `region` | Marketplace location slug or numeric ID from the URL. Use a string, e.g. `"manila"`; omit it to use Facebook's current location. |
| `includeAll`, `includeAny`, `exclude` | Title phrases: require every phrase, require at least one phrase, or reject any matching phrase, respectively. Matching ignores case and punctuation, uses whole words, and treats `64 GB` and `64GB` alike. |
| `locations` | Require at least one of these phrases in the displayed location. Omit to accept any location, including missing ones. |
| `minPrice`, `maxPrice` | Inclusive bounds in the listing's displayed currency; no currency conversion. Listings with unknown prices are excluded when either bound is set. |
| `maxNew` | Optional cap per watch per scan, in Marketplace result order. Matches over the cap can still alert later if they appear again. |

The scanner waits for stable link counts, reads visible cards and scrolls once by default (`scrolls`: 0–5 per watch). It stops on known IDs, no growth or 100 readable cards. Sold and pending English labels are excluded. Only displayed search cards are considered. The first matching watch owns a duplicate ID.

Advanced watch fields: `allowUnknownPrice: true` admits missing prices despite bounds. `titleGroups` is an OR of AND groups, e.g. `[["bike","red"],["scooter"]]`. `substring: true` uses literal case-insensitive title substrings for compatibility. `ramOptions` lists laptop RAM strings; MacBook matches lacking one get a note.

Top-level settings:

- `digest: true` sends one compact message with up to `maxPerScan` listings (default 5; range 1–5 for digests, 1–100 otherwise). Set `postEmpty: true` for a quiet-market digest. Failed scans with no cards never send an empty digest. Ranking is watch order then newest-first search order. `overflow` defaults to `"keep"` for later; `"discard"` records excess matches after successful delivery.
- `locale` and `timezoneId` configure Chromium, e.g. `"en-PH"` and `"Asia/Manila"`. Use English for badge and account labels. `delayMs` defaults to 2000 with up to 100% extra jitter. `zeroThreshold` defaults to 3 consecutive empty scans per watch. All watches empty fails immediately.

## Command interface

Use `node src/marketplaceMonitor.js --help` or `--version`. Invoke Node directly for `--json`: one result per cycle on stdout, diagnostics on stderr. Scan results include per-watch counts, total readable cards, unique new matches, selected items and delivered count. Treat output as private. `--dry-run` skips notifications, heartbeat, debug, seen and health writes; browser session files and empty lock databases may still be created. `--debug` saves tag names from unreadable links beside state. `--session` verifies access without searching and honors cooldowns; `--login` lets the owner resolve a checkpoint and rechecks after Enter. `--check-config` validates the file offline.

The cron wrapper passes `--require-state` to prevent accidental first scans after a missing mount, typo or failed import. Run `node src/marketplaceMonitor.js --config watchers.json --check-config --require-state --json` to validate the actual destination and count unique IDs offline. Exit 5 means **stop and verify the path and backup**. On a brand-new installation only, initialize history with `--baseline`. A failed baseline leaves the original history intact. Partial scans persist accepted deliveries and keep any overflow eligible, including with `overflow: "discard"`.

| Exit | Meaning |
| --- | --- |
| 0 | Success / signed in |
| 1 | Browser, HTTP, heartbeat, interruption or no readable cards |
| 2 | Partial scan (working searches still deliver) |
| 3 | Sign-in required or cannot verify account |
| 4 | Checkpoint, block or cooldown |
| 5 | Invalid arguments, config or seen data |
| 6 | Profile or state in use |
| 7 | Discord delivery failure |

## Troubleshooting

| What you see | What to check |
| --- | --- |
| Facebook requires sign-in or verification | Rerun `npm run login` in the same checkout. Confirm the account can open Marketplace before pressing Enter. |
| No listing cards appeared | Run `npm run scan -- --headed --dry-run` to inspect the search, region and sign-in state without posting. An unreadable page is treated as a failure when all watches are empty. |
| Cards scanned, but no unseen matches | Check title phrases, the displayed currency and location, and whether those listings have already alerted. Try broadening the query or relaxing filters. |
| Chromium is missing or the profile is in use | Install Chromium as shown above, or wait for the other scan or login command to finish before retrying. |

## Discord and scheduling

Create a Discord incoming webhook and supply `DISCORD_WEBHOOK_URL` in the environment; `.env` is not loaded automatically. `node src/marketplaceMonitor.js --test-notification` sends a test. Thread query parameters are preserved. Delivery retries a network error, 5xx or short 429 once. Ambiguous failures can duplicate a post. A 400 skips an individual message and reports failure; other errors stop delivery. Rejected IDs in the private health file are retried after other current matches so a bad listing cannot monopolize a small cap. Each accepted message is checkpointed immediately. A crash between acceptance and the local write can still repeat a message.

For cron, configure the [private wrapper](deploy/README.md) and verify your state first. Then adapt this service-user crontab entry:

```cron
0 */3 * * * /home/marketplace/app/deploy/run.sh >> /home/marketplace/.local/state/marketplace/scan.log 2>&1
```

Follow the [wrapper setup](deploy/README.md) first. Cron controls `--once`; `intervalMinutes` has no effect. Keep profile and state on local disk. SQLite holds exclusive sidecar locks while in use; OS locks release on exit, including crashes. Never delete a lock database to bypass contention.

## Seen listings and upgrades

Seen IDs persist indefinitely in `.marketplace/<config-basename>-seen.json`. For configs with the same filename, set a distinct top-level `stateFile` (relative to the config file, or absolute). Budget disk and memory for growth. Same-ID price changes stay silent; a new ID can alert.

Before updating an older checkout with a personalized `src/data/seen_items.json`, back it up. To keep prior deduplication, copy the backup to `.marketplace/watchers-seen.json` before your first run. The monitor also accepts an existing OpenClaw `fbm-seen-listings.json` copied to that destination. The Chromium profile from an older checkout can still be used if its Facebook session is valid.

## Verification

`npm run test:unit` runs browser-free tests. `npm test` runs the offline suite including Chromium. `npm run test:coverage` runs that suite with CI coverage thresholds. Fixtures intercept Facebook pages and webhook traffic. For live acceptance and rollback, follow the [release checklist](RELEASE.md).

# Facebook Marketplace Monitor

Watch Facebook Marketplace for specific items. Define searches in `watchers.json`, filter by title, price, and location, and get console alerts for listings you haven't seen. Discord alerts and scheduled scans are optional.

## Requirements

- **Node.js 22 or newer**, with npm, and **Git** to clone the repo. GitHub CLI is optional.
- **Playwright's Chromium browser**, installed below. You'll need a graphical browser session and an interactive terminal for the initial sign-in. After that, scans run headless by default.
- **A Facebook account that can open Marketplace** for reliable access to search listings. A new checkout has no Facebook session. Facebook may show public results without signing in, but if it requires login or verification, the account owner must complete it in Chromium. For unattended scans, sign in before scheduling them.

No Facebook API key, browser extension, cookie export, or Discord account is required for console alerts.

## First scan

1. **Clone the repo and install the dependencies.**

   ```bash
   git clone https://github.com/iamgerwin/facebook-marketplace-monitor.git
   cd facebook-marketplace-monitor
   npm ci
   npx playwright install chromium
   ```

   On Linux, if Playwright reports missing system libraries, run `npx playwright install --with-deps chromium` instead. Installing system packages may require administrator access.

2. **Choose what to watch.** In a fresh checkout, copy the example with `cp watchers.example.json watchers.json`. Edit `watchers.json` and replace the Manila phone and laptop examples with your items. Start with a search that returns results in Marketplace, then add [filters](#watch-a-specific-item). Keep your existing `watchers.json` if you're setting up a checkout that's already configured.

3. **Sign in to Facebook.** Run `npm run login`, sign in directly in the Chromium window, and complete any verification Facebook asks for. Confirm you can open Marketplace before pressing Enter in the terminal. The browser closes and saves its session locally in `user_data_dir/`. Run scheduled scans from the same checkout under a user that can access that profile. Keep the profile private; don't share your Facebook password, verification codes, or cookies.

4. **Run one scan before scheduling.**

   ```bash
   npm run scan
   ```

   The console shows counts for each watch and alerts for up to `maxNew` unseen matches per watch when a cap is set. Matches on the first scan are treated as new; after an alert, the listing ID is saved so it won't alert again. If the scan finds zero matches, check the search and filters before you schedule it.

Use `npm start` to scan immediately and keep running at `intervalMinutes`. If you omit `watchers.json`, the default is a single `macbook` search every ten minutes. To use another config, run `npm run scan -- --config /path/to/watchers-bike.json`; `npm start` accepts the same option.

## Setup with an AI assistant

1. Give the assistant the item names or models, Marketplace area, and any budget, required terms, or exclusions. Ask it to create or update `watchers.json` using the example below and preserve your existing watches unless you want them replaced.
2. The assistant can install the repo and prepare the config. When sign-in or verification is needed, it should hand off `npm run login` to you in an interactive terminal and wait for confirmation. Enter credentials only in Facebook's browser window.
3. After sign-in, the assistant can run `npm run scan` from the same checkout and summarize the console counts and listing links. If searches return no cards, review the search together in `npm run scan -- --headed` before setting a schedule. Use `npm run test:unit` for a browser-free code check; it does not verify live Marketplace access.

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
| `name` | Optional label for logs and Discord. Defaults to `query`. |
| `region` | Marketplace location slug or numeric ID from the URL. Use a string, e.g. `"manila"`; omit it to use Facebook's current location. |
| `includeAll`, `includeAny`, `exclude` | Title phrases: require every phrase, require at least one phrase, or reject any matching phrase, respectively. Matching ignores case and punctuation, uses whole words, and treats `64 GB` and `64GB` alike. |
| `locations` | Require at least one of these phrases in the displayed location. Omit to accept any location, including missing ones. |
| `minPrice`, `maxPrice` | Inclusive bounds in the listing's displayed currency; no currency conversion. Listings with unknown prices are excluded when either bound is set. |
| `maxNew` | Optional cap per watch per scan, in Marketplace result order. Matches over the cap can still alert later if they appear again. |

The scanner reads the listing cards initially rendered on each search page. It doesn't open listing details, so filters apply only to what appears on the cards. Listings that appear in multiple searches alert once, under the first matching watch that selects them.

## Troubleshooting

| What you see | What to check |
| --- | --- |
| Facebook requires sign-in or verification | Rerun `npm run login` in the same checkout. Confirm the account can open Marketplace before pressing Enter. |
| No listing cards appeared | Run `npm run scan -- --headed` to see whether the search actually returns results, the region is correct, or Facebook is asking for verification. A page with no readable listing cards does not confirm there are no listings. |
| Cards scanned, but no unseen matches | Check title phrases, the displayed currency and location, and whether those listings have already alerted. Try broadening the query or relaxing filters. |
| Chromium is missing or the profile is in use | Install Chromium as shown above, or wait for the other scan or login command to finish before retrying. |

## Discord and scheduling

To enable Discord, create a channel webhook and supply its URL as `DISCORD_WEBHOOK_URL` in the monitor's environment. The monitor doesn't load `.env` automatically. Run `npm run scan` with an unseen match to verify delivery. Successful posts become seen; an unsuccessful post stops delivery for that run and leaves that listing and the remaining listings eligible on the next scan. Keep the URL private.

For cron or another scheduler, use `npm run scan` rather than `npm start`. For example, open `crontab -e` and adapt this entry:

```cron
0 */3 * * * cd /absolute/path/to/facebook-marketplace-monitor && /absolute/path/to/node src/marketplaceMonitor.js --once >> "$HOME/marketplace-monitor.log" 2>&1
```

If using Discord from cron, supply the webhook through the scheduler's private environment or a local wrapper. Run only one scan at a time per checkout: the login command and all scans share the Chromium profile.

## Seen listings and upgrades

Seen IDs persist in `.marketplace/<config-basename>-seen.json`. For configs with the same filename, set a distinct top-level `stateFile` (relative to the config file, or absolute). An empty search or failed scan doesn't clear seen IDs.

Before updating an older checkout with a personalized `src/data/seen_items.json`, back it up. To keep prior deduplication, copy the backup to `.marketplace/watchers-seen.json` before your first run. The monitor also accepts an existing OpenClaw `fbm-seen-listings.json` copied to that destination. The Chromium profile from an older checkout can still be used if its Facebook session is valid.

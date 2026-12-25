# Facebook Marketplace Monitor

Run one or more saved Marketplace searches with Playwright. Filter the results by product, price, and location, then get console alerts or optional Discord notifications for new listings.

## Quick start

Requires Node.js 22+ and a machine where you can open Chromium for the initial Facebook sign-in.

```bash
gh repo clone iamgerwin/facebook-marketplace-monitor
cd facebook-marketplace-monitor
npm ci
npx playwright install chromium
cp watchers.example.json watchers.json
```

1. Edit `watchers.json`. The example watches for iPhone 15 Pro, iPhone 16 Pro, and higher-memory MacBook Pros around Manila. Replace the watches with the items and location you want.
2. Run `npm run login`. Sign in in Chromium, confirm you can open Marketplace, then press Enter in the terminal to save the session in `user_data_dir/`.
3. Run `npm run scan` for one scan, or `npm start` to scan immediately and repeat. Add `-- --headed` to see what Chromium sees. Use `-- --config /path/to/watchers-bike.json` to load a different config.

Without a `watchers.json`, the default is a single `macbook` search every ten minutes. If Facebook asks you to sign in again, rerun `npm run login`.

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

## Discord and scheduling

To enable Discord, create a channel webhook and supply its URL as `DISCORD_WEBHOOK_URL` in the monitor's environment. Run `npm run scan` to verify it. Successful posts become seen; an unsuccessful post stops delivery for that run and leaves that listing and the remaining listings eligible on the next scan. Keep the URL private.

For cron or another scheduler, use `npm run scan` rather than `npm start`. For example, open `crontab -e` and adapt this entry:

```cron
0 */3 * * * cd /absolute/path/to/facebook-marketplace-monitor && /absolute/path/to/node src/marketplaceMonitor.js --once >> "$HOME/marketplace-monitor.log" 2>&1
```

If using Discord from cron, supply the webhook through the scheduler's private environment or a local wrapper. Run only one scan at a time per checkout: the login command and all scans share the Chromium profile.

## Seen listings and upgrades

Seen IDs persist in `.marketplace/<config-basename>-seen.json`. For configs with the same filename, set a distinct top-level `stateFile` (relative to the config file, or absolute). An empty search or failed scan doesn't clear seen IDs.

Before updating an older checkout with a personalized `src/data/seen_items.json`, back it up. To keep prior deduplication, copy the backup to `.marketplace/watchers-seen.json` before your first run. The monitor also accepts an existing OpenClaw `fbm-seen-listings.json` copied to that destination. The Chromium profile from an older checkout can still be used if its Facebook session is valid.

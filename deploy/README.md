# Linux deployment and live checks

Use Ubuntu 24.04 as in CI (Playwright 1.58.2 cannot provision Chromium on Ubuntu 26.04), encrypted disk and a dedicated non-root `marketplace` account with a private home. Install Git, cron, logrotate, Xauth and Node 22.13+ system-wide. Confirm `node -v` under cron's PATH. Have an administrator provision Playwright OS packages if necessary. As the service user:

```sh
umask 077
git clone https://github.com/iamgerwin/facebook-marketplace-monitor.git "$HOME/app"
cd "$HOME/app"
# After release approval only: git checkout --detach v0.0.1
npm ci
node src/marketplaceMonitor.js --version
npx playwright install --with-deps chromium
mkdir -p "$HOME/.config/marketplace" "$HOME/.local/state/marketplace"
cp -n deploy/.env.example "$HOME/.config/marketplace/monitor.env"
cp -n watchers.example.json "$HOME/.config/marketplace/watchers.json"
chmod 600 "$HOME"/.config/marketplace/*
```

Edit the private JSON or restore the [migration files](../MIGRATION.md). Set an explicit absolute `stateFile` outside the checkout or use `"stateFile":"watchers-seen.json"` beside the private config. Set regions, locale and time zone. Start with at most four watches every three hours; avoid intervals under an hour. Respect site terms and stop on restrictions. A timeout or 5xx gets two retries after 1 and 2 seconds. 403, 429 and checkpoints stop searches and persist a six-hour cooldown (longer Retry-After wins).

Use an editor or secret manager to fill the trusted shell file `monitor.env` (never paste secrets into commands). The wrapper checks this file **before sourcing it**: regular file, no symlink, owned by the service user, mode 0600 or 0400. Keep the containing directory 0700. Check these permissions before sourcing it manually too.

Use a **test** webhook first and preferably a separate `HEALTH_WEBHOOK_URL`. Register an independent external check, e.g. Healthchecks.io, period 3h, grace 30m, email/pager independent of Discord. Put its HTTPS success URL in `HEARTBEAT_URL` without embedded username or password. The wrapper requires a listing webhook and heartbeat and executes `--once --require-state --config "$WATCH_CONFIG"`. Normal scans with these variables loaded can post and ping the external service. Disable shell tracing.

## Remote session and recovery

On a trusted VPS enable SSH X11 forwarding with `X11UseLocalhost yes`. Start a local X server (e.g. XQuartz), then `ssh -X marketplace@HOST` from a trusted workstation. Verify `echo "$DISPLAY"` shows the forwarded display. Never open X11, VNC or browser debugging ports to the network. Use a dedicated workstation session. If forwarding fails, check Xauth and sshd settings before proceeding.

```sh
cd "$HOME/app"
set -a
. "$HOME/.config/marketplace/monitor.env"
set +a
node src/marketplaceMonitor.js --config "$WATCH_CONFIG" --check-config
npm run login -- --config "$WATCH_CONFIG"
npm run session -- --config "$WATCH_CONFIG"
node src/marketplaceMonitor.js --config "$WATCH_CONFIG" --dry-run --json
```

The owner enters passwords, 2FA and checkpoint answers **only** in Chromium. Press Enter after Marketplace loads. Exit 3 / “Signed out” or 4 / “Facebook checkpoint”: pause cron and contact the account owner. The owner may resolve verification using `--login`. A block during login or session verification persists a cooldown. Wait until it expires before repeating `--session` and `--dry-run`; avoid repeatedly opening Facebook. Resume after both succeed. A valid session requires Facebook cookies plus signed-in navigation; markup and languages can change.

Verify the next scheduled scan, external ping and recovery notice. Failures are throttled per current cause for six hours in `$PROFILE_DIR.health.json`; use one profile per schedule. If Discord fails, inspect stderr and the external check.

## Separate live smoke test

Before running the wrapper, prepare a separate test history. For a migration, use a copy of the verified import. For a **fresh installation only**, run `node src/marketplaceMonitor.js --config "$WATCH_CONFIG" --baseline` to suppress all current matches, or `node src/marketplaceMonitor.js --config "$WATCH_CONFIG" --once` for a first delivery to the test webhook. A quiet first run with no deliveries may leave history absent; use a baseline in that case. Verify the state file offline:

```sh
node src/marketplaceMonitor.js --config "$WATCH_CONFIG" --check-config --require-state --json
```

If `seen` differs from the expected import count or the check fails, stop and reconcile the destination. Never initialize a blank history to bypass a missing import.

1. On a test profile and state copy verify each search's region, visible titles, prices, locations, badges and missing fields against `--headed --dry-run --json`. Compare the website's price filter with local results. Keep filters local until URL behavior is verified. Never upload page dumps. Recreate observed markup with fictitious content for regression tests.
2. Verify `node src/marketplaceMonitor.js --test-notification`, then `deploy/run.sh` and its exit status. Compare several cycles against the source. Check cap, link targets, quiet cycles, state and absence of duplicate alerts. Use `--baseline` only if intentionally suppressing all current matches.
3. With test destinations, temporarily point `WATCH_CONFIG` in a **test env file** to a missing path. Run `MONITOR_ENV=/absolute/test.env deploy/run.sh`; verify exit 5 and health delivery. Restore it and confirm recovery. Withhold a scheduled ping past grace and confirm independent paging. Use a test webhook failure to check exit 7 with an eligible listing.
4. Set the scheduler host time zone explicitly (legacy Asia/Manila; verify `timedatectl`). Install `deploy/logrotate.conf` under `/etc/logrotate.d/` as root, adjusting paths. Set this service user's crontab after cutover approval:

```cron
PATH=/usr/local/bin:/usr/bin:/bin
0 */3 * * * /home/marketplace/app/deploy/run.sh >> /home/marketplace/.local/state/marketplace/scan.log 2>&1
```

Verify a real cron invocation, timestamps and heartbeat. CI exercises the shell wrapper and Node process against local browser fixtures and simulated webhooks. Remote X11, live Facebook/Discord and the target scheduler require operator verification. Record evidence against the [scorecard](../SCORECARD.md).

## Backup, update and rollback

Stop cron and browser processes. Treat the profile (default `user_data_dir`, override `PROFILE_DIR`) as a credential. Keep directories 0700, files 0600, backups encrypted with an owner-held key (e.g. pipe `tar` into `age`), transfer over SSH and restore into an empty private directory on encrypted storage. Include config, seen and health state; manage secrets separately. Verify counts and `--session` on restore. If the profile fails, keep it offline and sign in with a fresh directory. Only after verifying no browser is running, move stale Chromium `SingletonLock`, `SingletonCookie` and `SingletonSocket` aside on the **restored copy**.

Pin an approved release tag. Pause cron, snapshot private data, `git fetch --tags`, `git checkout --detach TAG`, run `npm ci`, reinstall matching Chromium with dependencies, `npm test`, session and dry run. Resume after verification. For rollback repeat with the previous tag and the latest compatible seen data; reconcile accepted IDs before restoring older state. For dependency updates review lockfile changes, test the new Playwright/browser pair together and repeat live checks before tagging.

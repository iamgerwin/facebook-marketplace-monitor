# Operator instructions

Use Node 22.13+, `npm ci`, `npx playwright install chromium` and `npm test`. Run `npm run test:coverage` for the CI checks. Tests use local fixtures and mocked delivery. Keep them offline. No agent runtime is required. See [RELEASE.md](RELEASE.md) before preparing a release; version metadata does not authorize tagging, publication or cutover.

Preserve existing watches. Start from `watchers.example.json` for new setups; keep real config and state private. Run `node src/marketplaceMonitor.js --check-config --config FILE --json`. Hand `npm run login -- --config FILE` to the human in an interactive terminal. Never request credentials, 2FA responses, cookies, profile exports or webhook URLs in chat. Stop on checkpoints.

For existing schedules run `node src/marketplaceMonitor.js --check-config --require-state --config FILE --json` and verify the unique ID count before touching the browser. Never replace missing history with a blank file. Use `node src/marketplaceMonitor.js --session --config FILE --json`, then `--dry-run --config FILE --json`. Parse stdout and [exit codes](README.md#command-interface). Do not retry blocked sessions. Baselines alter history, normal scans can post, and test notifications are real. Obtain approval before external tests or cutover. Follow [migration gates](MIGRATION.md) and [deployment instructions](deploy/README.md).

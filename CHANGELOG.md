# Changelog

## 0.0.1 — 2026-12-25

Initial standalone release under the [MIT License](LICENSE). Earlier `1.0.0` package metadata was a placeholder. This repository uses Git tags for deployment and disables npm publication.

### Features and migration changes

- Require Node 22.13+ and explicit watcher configuration (default filename `watchers.json`). Remove the implicit search. Limit new alerts to five per scan by default.
- Add digest, baseline, dry run, JSON and health commands, private profile support, shared locks, retry limits and per-message persistence.
- Add cron deployment, migration and recovery instructions, offline browser tests and push/PR CI.
- Cron requires existing seen state. Verify imports offline with `--check-config --require-state`. Failed baselines leave history intact; individual Discord rejections yield to fresh matches on later scans.
- Session checks honor persisted blocks. The cron wrapper rejects unsafe environment files and the monitor rejects invalid heartbeat URLs before delivery.
- Add `--version`, an explicit example digest configuration, end-to-end offline CLI checks and CI coverage thresholds.

See the [scorecard](SCORECARD.md) and [release checklist](RELEASE.md) for open acceptance items.

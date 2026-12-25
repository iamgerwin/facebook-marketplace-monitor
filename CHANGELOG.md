# Changelog

## Unreleased

- Require Node 22.13+ and explicit watcher configuration (default filename `watchers.json`). Remove the implicit search. Limit new alerts to five per scan by default.
- Add digest, baseline, dry run, JSON and health commands, private profile support, shared locks, retry limits and per-message persistence.
- Add cron deployment, migration and recovery instructions, offline browser tests and push/PR CI.
- Cron requires existing seen state. Verify imports offline with `--check-config --require-state`. Failed baselines leave history intact; individual Discord rejections yield to fresh matches on later scans.
- Review the private migration and owner decisions before tagging a production release.

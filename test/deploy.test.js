const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');

test('cron wrapper loads private settings, changes directory and preserves status', { skip: process.platform === 'win32' }, t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cron-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'monitor.env');
  fs.writeFileSync(file, 'WATCH_CONFIG=/private/config\nPROFILE_DIR=/private/profile\nDISCORD_WEBHOOK_URL=test\nHEARTBEAT_URL=test\n', { mode: 0o600 });
  fs.writeFileSync(path.join(dir, 'node'), `#!/bin/sh
test -f "$1" && test "$*" = 'src/marketplaceMonitor.js --once --require-state --config /private/config' &&
test "$DISCORD_WEBHOOK_URL" = test && exit 7
exit 1
`, { mode: 0o700 });
  const run = spawnSync('/bin/sh', [path.resolve('deploy/run.sh')], {
    cwd: dir, env: { HOME: dir, MONITOR_ENV: file, PATH: `${dir}:/usr/bin:/bin` },
  });
  assert.equal(run.status, 7);
});

test('wrapper rejects shared settings before executing the file', { skip: process.platform === 'win32' }, t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cron-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'monitor.env');
  fs.writeFileSync(file, 'echo fixture-secret >&2\nexit 99\n');
  fs.chmodSync(file, 0o644);
  const run = spawnSync('/bin/sh', [path.resolve('deploy/run.sh')], {
    cwd: dir, env: { HOME: dir, MONITOR_ENV: file, PATH: '/usr/bin:/bin' }, encoding: 'utf8',
  });
  assert.equal(run.status, 5);
  assert.doesNotMatch(run.stderr, /fixture-secret/);
});

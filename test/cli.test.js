const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { readSeen } = require('../src/utils/fileUtils');

function harness(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'monitor-cli-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const stateFile = path.join(dir, 'seen.json');
  const config = path.join(dir, 'watches.json');
  const events = path.join(dir, 'events');
  const profile = path.join(dir, 'profile');
  const settings = {
    stateFile, digest: true, delayMs: 0,
    watches: [{ query: 'bike', region: 'manila', scrolls: 0 }],
  };
  const env = {
    HOME: process.env.HOME, PATH: `${path.dirname(process.execPath)}:${process.env.PATH}`,
    NODE_OPTIONS: `--require="${path.resolve('fixtures/offline-cli.cjs')}"`,
    MONITOR_ENV: path.join(dir, 'monitor.env'), PROFILE_DIR: profile, EVENT_FILE: events,
    WATCH_CONFIG: config, DISCORD_WEBHOOK_URL: 'https://discord.com/api/webhooks/1/fixture-secret',
    HEALTH_WEBHOOK_URL: 'https://discord.com/api/webhooks/2/fixture-secret',
    HEARTBEAT_URL: 'https://heartbeat.invalid/fixture-secret',
  };
  for (const key of ['PLAYWRIGHT_BROWSERS_PATH', 'NODE_V8_COVERAGE']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  fs.writeFileSync(env.MONITOR_ENV, '', { mode: 0o600 });
  fs.writeFileSync(stateFile, '[]');
  function run(expected, scenario, ...flags) {
    fs.writeFileSync(config, JSON.stringify(settings));
    fs.writeFileSync(events, '');
    const cron = !flags.length;
    const command = cron ? path.resolve('deploy/run.sh') : process.execPath;
    const args = cron ? [] : ['src/marketplaceMonitor.js', '--json', '--config', config, ...flags];
    const result = spawnSync(command, args, {
      env: { ...env, SCENARIO: scenario }, encoding: 'utf8', timeout: 20000,
    });
    assert.ifError(result.error);
    assert.doesNotMatch(result.stderr + result.stdout, /fixture-secret|https:\/\/discord\.com/);
    assert.equal(result.status, expected, result.stderr);
    const calls = fs.readFileSync(events, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));
    for (const call of calls.filter(call => call.type === 'launch')) assert.deepEqual(call.secrets, []);
    return { calls, types: calls.map(call => call.type), json: cron ? null : JSON.parse(result.stdout) };
  }
  return { run, stateFile, settings, env, health: `${profile}.health.json` };
}

test('real cron entrypoint: failed Discord delivery → restart → recovery → quiet scan', t => {
  const { run, stateFile } = harness(t);
  const failure = run(7, 'reject');
  assert.deepEqual(failure.types, ['launch', 'listing', 'health']);
  assert.match(failure.calls[2].content, /HTTP 401/);
  assert.equal(readSeen(stateFile).size, 0);
  const recovery = run(0, 'success');
  assert.deepEqual(recovery.types, ['launch', 'listing', 'health', 'heartbeat']);
  assert.match(recovery.calls[1].content, /Blue bike/);
  assert.match(recovery.calls[2].content, /recovered/);
  assert.deepEqual([...readSeen(stateFile)], ['123']);
  assert.deepEqual(run(0, 'success').types, ['launch', 'heartbeat']);
});

test('session requires authentication and respects a block across invocations', t => {
  const { run } = harness(t);
  assert.equal(run(3, 'public', '--session').json.error, 'login');
  assert.equal(run(0, 'success', '--session').json.session, 'signed in');
  assert.deepEqual(run(4, 'block', '--session').types, ['launch']);
  assert.deepEqual(run(4, 'success', '--session').types, []);
  assert.deepEqual(run(4, 'success').types, ['health']);
});

test('dry run, partial scan and notification test preserve CLI results and side effects', t => {
  const { run, stateFile, settings, health } = harness(t);
  const preview = run(0, 'success', '--dry-run');
  assert.equal(preview.json.selected[0].id, '123');
  assert.deepEqual(preview.types, ['launch']);
  assert.equal(fs.existsSync(health), false);
  assert.equal(fs.readFileSync(stateFile, 'utf8'), '[]');
  settings.watches.push({ query: 'missing' });
  const partial = run(2, 'success', '--once');
  assert.deepEqual(partial.types, ['launch', 'listing', 'health']);
  assert.equal(partial.json.result.delivered, 1);
  assert.match(partial.json.message, /404/);
  assert.deepEqual(run(0, 'success', '--test-notification').types, ['listing']);
});

test('startup failures never post listings, ping success or disclose private values', t => {
  const { run, env } = harness(t);
  assert.deepEqual(run(1, 'launch-error').types, ['launch', 'health']);
  env.HEARTBEAT_URL = 'http://heartbeat.invalid/fixture-secret';
  assert.deepEqual(run(5, 'success').types, ['health']);
  assert.deepEqual(run(5, 'success').types, []);
  assert.equal(run(5, 'success', '--baseline', '--dry-run').json.error, 'config');
});

test('SIGTERM while awaiting Discord saves the accepted digest and withholds the heartbeat', t => {
  const { run, stateFile } = harness(t);
  const interrupted = run(1, 'terminate', '--once');
  assert.deepEqual(interrupted.types, ['launch', 'listing', 'health']);
  assert.match(interrupted.json.message, /Interrupted/);
  assert.deepEqual([...readSeen(stateFile)], ['123']);
});

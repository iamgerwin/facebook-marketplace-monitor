const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { scan } = require('../src/scan');
const { navigate } = require('../src/browser');
const { lock, report, completeScan, Failure, readHealth } = require('../src/utils/operations');
const { readSeen } = require('../src/utils/fileUtils');
const { discordNotifier } = require('../src/utils/notifications');

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fbm-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const config = { stateFile: path.join(dir, 'seen'), watches: ['1', '2', '3'].map(name => ({ name, query: name })) };
  const read = async (_, { name }) => [{ id: name, title: 'Chair', location: '', link: `https://www.facebook.com/marketplace/item/${name}/` }];
  return { config, read, dir };
}

test('isolates middle failure; checkpoint stops later loads but delivers earlier results', async t => {
  for (const kind of ['failure', 'blocked']) {
    const { config, read } = setup(t);
    const posted = [];
    await assert.rejects(scan(null, config, item => posted.push(item.id), {
      read: (_, watch) => {
        if (watch.name === '2') throw new Failure(kind, 'test');
        return read(_, watch);
      },
    }), { kind: kind === 'blocked' ? 'blocked' : 'partial' });
    assert.deepEqual(posted, kind === 'blocked' ? ['1'] : ['1', '3']);
    assert.deepEqual([...readSeen(config.stateFile)], posted);
  }
});

test('dry run, failed digest, cap, deferred overflow and baseline', async t => {
  const { config, read } = setup(t);
  Object.assign(config, { digest: true, maxPerScan: 2 });
  const fail = () => { throw new Error('offline'); };
  await scan(null, config, fail, { read, dry: true });
  assert.equal(fs.existsSync(config.stateFile), false);
  await assert.rejects(scan(null, config, fail, { read }), /offline/);
  assert.equal(readSeen(config.stateFile).size, 0);
  const messages = [];
  await scan(null, config, msg => messages.push(msg), { read });
  assert.equal(messages.length, 1);
  assert.deepEqual([...readSeen(config.stateFile)], ['1', '2']);
  await scan(null, config, fail, { read, baseline: true });
  assert.equal(readSeen(config.stateFile).size, 3);
});

test('failed baseline preserves the original bytes; partial delivery never discards overflow', async t => {
  const { config, read } = setup(t);
  const original = '{"seen":["99"],"lastRun":"fixture"}';
  fs.writeFileSync(config.stateFile, original);
  Object.assign(config, { maxPerScan: 1, overflow: 'discard' });
  const opts = { read: (_, watch) => {
    if (watch.name === '3') throw new Failure('failure', 'HTTP 500');
    return read(_, watch);
  } };
  await assert.rejects(scan(null, config, null, { ...opts, baseline: true }), { kind: 'partial' });
  assert.equal(fs.readFileSync(config.stateFile, 'utf8'), original);
  await assert.rejects(scan(null, config, () => {}, opts), { kind: 'partial' });
  assert.deepEqual([...readSeen(config.stateFile)], ['99', '1']);
  await scan(null, config, () => {}, { read });
  assert.deepEqual([...readSeen(config.stateFile)], ['99', '1', '2', '3']);
});

test('digest quiet cycles distinguish no new matches from no readable cards', async t => {
  const { config, read } = setup(t);
  Object.assign(config, { digest: true, postEmpty: true });
  const posts = [];
  await scan(null, config, null, { read, baseline: true });
  await scan(null, config, msg => posts.push(msg), { read });
  await assert.rejects(scan(null, config, msg => posts.push(msg), { read: () => [] }), /No readable/);
  assert.equal(posts.length, 1);
  assert.match(posts[0], /3 scanned .* 0 new/);
});

test('interruption persists accepted IDs; rejected listing does not block next', async t => {
  const { config, read } = setup(t);
  const controller = new AbortController();
  await assert.rejects(scan(null, config, () => controller.abort(), { read, signal: controller.signal }), /Interrupted/);
  assert.deepEqual([...readSeen(config.stateFile)], ['1']);
  await assert.rejects(scan(null, config, item => {
    if (item.id === '2') throw Object.assign(new Error(), { status: 400 });
  }, { read }), { kind: 'delivery' });
  assert.deepEqual([...readSeen(config.stateFile)], ['1', '3']);
});

test('zero cards fail; repeated empty watch becomes partial; alerts throttle and recover', async t => {
  const { config, read, dir } = setup(t);
  await assert.rejects(scan(null, config, null, { read: () => [] }), /No readable/);
  const file = path.join(dir, 'health');
  const health = readHealth(file);
  config.zeroThreshold = 2;
  const opts = { health, read: (_, watch) => watch.name === '2' ? [] : read(_, watch) };
  await scan(null, config, () => {}, opts);
  await assert.rejects(scan(null, config, null, opts), { kind: 'partial' });
  const sent = [];
  for (const error of [new Failure('login', 'login'), new Failure('login', 'login'), null]) {
    await report(file, readHealth(file), error, text => sent.push(text));
  }
  assert.equal(sent.length, 2);
  assert.match(sent[1], /recovered/);
});

test('400 across cron runs gives the next listing a turn even with a cap of one', async t => {
  const { config, dir } = setup(t);
  const file = path.join(dir, 'health');
  config.watches = [{ name: 'Chairs', maxNew: 1 }];
  config.maxPerScan = 1;
  config.overflow = 'discard';
  const read = () => ['1', '2'].map(id => ({ id, title: 'Chair', location: '' }));
  const health = readHealth(file);
  const reject = () => { throw Object.assign(new Error(), { status: 400 }); };
  await assert.rejects(scan(null, config, reject, { read, health }), { kind: 'delivery' });
  await report(file, health, new Failure('delivery', 'rejected'));
  const next = readHealth(file);
  const posts = [];
  await scan(null, config, item => posts.push(item.id), { read, health: next });
  assert.deepEqual(posts, ['2']);
  assert.deepEqual([...readSeen(config.stateFile)], ['2']);
  await scan(null, config, item => posts.push(item.id), { read, health: next });
  assert.deepEqual(posts, ['2', '1']);
  assert.deepEqual(next.deferred, []);
});

test('HTTP backoff is bounded; blocking responses stop immediately', async () => {
  for (const status of [503, 403, 429, 404]) {
    let attempts = 0;
    const page = { url: () => 'https://www.facebook.com/marketplace/', goto: async () => {
      attempts++;
      return { status: () => status, ok: () => false, headers: () => ({ 'retry-after': '86400' }) };
    } };
    await assert.rejects(navigate(page, '', async () => {}), error =>
      error.message.includes(String(status)) && (status !== 429 || error.retryMs === 86400000));
    assert.equal(attempts, status === 503 ? 3 : 1);
  }
});

test('checkpoint and login redirects take precedence over retryable navigation errors', async () => {
  for (const [path, kind] of [['checkpoint/', 'blocked'], ['login.php', 'login']]) {
    for (const timeout of [false, true]) {
      let attempts = 0;
      await assert.rejects(navigate({
        url: () => `https://www.facebook.com/${path}`,
        goto: async () => {
          attempts++;
          if (timeout) throw Object.assign(new Error(), { name: 'TimeoutError' });
          return { status: () => 503 };
        },
      }, '', async () => {}), { kind });
      assert.equal(attempts, 1);
    }
  }
});

test('heartbeat follows local health persistence and recovery, without false recovery during an outage', async t => {
  const { dir } = setup(t);
  const file = path.join(dir, 'health');
  const endpoint = 'https://example.invalid/secret';
  let pings = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    pings++;
    return new Response(null, { status: 503 });
  });
  const health = { zeros: {}, alert: 'login', sent: Date.now() };
  await assert.rejects(completeScan(file, health, () => { throw new Error(); }, endpoint), { kind: 'delivery' });
  assert.equal(pings, 0);
  assert.equal(readHealth(file).alert, 'login');
  const messages = [];
  const notify = message => messages.push(message);
  for (let i = 0; i < 2; i++) {
    const state = readHealth(file);
    try {
      await completeScan(file, state, notify, endpoint);
      assert.fail('expected heartbeat failure');
    } catch (error) {
      assert.equal(error.causeKey, 'heartbeat');
      await report(file, state, error, notify);
    }
  }
  assert.equal(pings, 2);
  assert.equal(messages.length, 2);
  assert.match(messages[0], /recovered/);
  assert.match(messages[1], /Heartbeat failed/);
  assert.doesNotMatch(JSON.stringify(messages), /secret/);
});

test('Discord preserves threads, retries network/5xx once and stops on invalid webhook', async t => {
  let responses = [503, 200, 0, 200, 401];
  t.mock.method(globalThis, 'fetch', async url => {
    assert.equal(url.searchParams.get('thread_id'), '42');
    const status = responses.shift();
    if (!status) throw new Error();
    return new Response(null, { status });
  });
  const send = discordNotifier('https://canary.discord.com/api/webhooks/123/test?thread_id=42', async () => {});
  await send('test');
  await send('test');
  await assert.rejects(send('test'), { status: 401 });
  assert.equal(responses.length, 0);
});

test('CLI config and contention exit codes, JSON and secret-safe errors', t => {
  const { dir } = setup(t);
  const profile = path.join(dir, 'profile');
  const run = (...args) => spawnSync(process.execPath, ['src/marketplaceMonitor.js', '--json', ...args], {
    env: { PROFILE_DIR: profile, HOME: dir }, encoding: 'utf8', timeout: 5000,
  });
  const unlock = lock(profile);
  assert.equal(run('--session').status, 6);
  unlock();
  const result = run('--once', '--config', path.join(dir, 'absent'));
  assert.equal(result.status, 5);
  assert.match(JSON.parse(result.stdout).message, /Copy/);
  assert.equal(run('--check-config', '--config', 'watchers.example.json').status, 0);
  assert.equal(run('--test-notification').status, 7);
  assert.equal(run('--login').status, 3);
});

test('cron requires a valid history before browser launch; offline check counts unique imported IDs', t => {
  const { dir, config } = setup(t);
  const file = path.join(dir, 'config.json');
  fs.writeFileSync(file, JSON.stringify(config));
  const run = flag => spawnSync(process.execPath, ['src/marketplaceMonitor.js', '--json', '--config', file, '--require-state', flag], {
    env: { PROFILE_DIR: path.join(dir, 'profile'), HOME: dir }, encoding: 'utf8', timeout: 5000,
  });
  assert.equal(run('--once').status, 5);
  assert.equal(fs.existsSync(config.stateFile), false);
  fs.writeFileSync(config.stateFile, '["not-an-id"]');
  assert.equal(run('--once').status, 5);
  fs.writeFileSync(config.stateFile, '{"seen":["1","1","2"]}');
  const check = run('--check-config');
  assert.equal(check.status, 0);
  assert.equal(JSON.parse(check.stdout).seen, 2);
});

test('a killed process leaves no stale state lock', t => {
  const { dir } = setup(t);
  const resource = path.join(dir, 'state');
  const killed = spawnSync(process.execPath, ['-e', `
    require('./src/utils/operations').lock(process.argv[1]);
    process.kill(process.pid, 'SIGKILL');
  `, resource]);
  assert.equal(killed.signal, 'SIGKILL');
  lock(resource)();
});

test('blocked scan persists cooldown; no repeated page load or success ping', t => {
  const { config, dir } = setup(t);
  const profile = path.join(dir, 'profile');
  const file = path.join(dir, 'config.json');
  fs.writeFileSync(file, JSON.stringify(config));
  const mock = path.join(dir, 'offline.cjs');
  fs.writeFileSync(mock, `
    const { chromium } = require(${JSON.stringify(require.resolve('playwright'))});
    const fs = require('node:fs');
    global.fetch = async () => { throw Error('unexpected ping'); };
    chromium.launchPersistentContext = async () => ({
      pages: () => [{ url: () => 'https://www.facebook.com/marketplace/', goto: async () => {
        fs.appendFileSync(process.env.PROFILE_DIR + '.loads', 'x');
        return { status: () => 403, headers: () => ({}) };
      } }],
      close: async () => {},
    });
  `);
  for (let i = 0; i < 2; i++) {
    const result = spawnSync(process.execPath, ['-r', mock, 'src/marketplaceMonitor.js', '--config', file, '--once', '--json'], {
      env: { HOME: dir, PROFILE_DIR: profile, HEARTBEAT_URL: 'https://example.invalid/private' }, encoding: 'utf8',
    });
    assert.equal(result.status, 4);
    assert.equal(JSON.parse(result.stdout).error, 'blocked');
    assert.doesNotMatch(result.stderr, /example.invalid/);
  }
  assert.equal(fs.readFileSync(profile + '.loads', 'utf8'), 'x');
});

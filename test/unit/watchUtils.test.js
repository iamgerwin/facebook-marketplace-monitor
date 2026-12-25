const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { readSeen, writeSeen } = require('../../src/utils/fileUtils');
const { discordNotifier } = require('../../src/utils/notifications');
const { loadConfig, matchesWatch, searchUrl } = require('../../src/utils/watchConfig');

const ROOT = path.join(__dirname, '../..');

function tempDir(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'marketplace-unit-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}

test('loads the example and encodes Marketplace search terms', () => {
  const { watches } = loadConfig(ROOT, path.join(ROOT, 'watchers.example.json'));
  assert.equal(watches.length, 3);
  const url = new URL(searchUrl({ ...watches[2], query: 'MacBook Pro & 64 GB' }));
  assert.equal(url.origin, 'https://www.facebook.com');
  assert.equal(url.pathname, '/marketplace/manila/search/');
  assert.equal(url.searchParams.get('query'), 'MacBook Pro & 64 GB');
  assert.equal(url.searchParams.get('sortBy'), 'creation_time_descend');
});

test('matches whole title and location phrases and uses inclusive price bounds', () => {
  const { watches } = loadConfig(ROOT, path.join(ROOT, 'watchers.example.json'));
  const watch = { ...watches[2], locations: ['Quezon City'], maxPrice: 50000 };
  const item = { title: 'MacBook-Pro M4 with 64GB', amount: 50000, location: 'Quezon City, NCR' };
  assert.equal(matchesWatch(item, watch), true);
  assert.equal(matchesWatch({ ...item, amount: watch.minPrice }, watch), true);
  assert.equal(matchesWatch({ ...item, amount: watch.maxPrice + 1 }, watch), false);
  assert.equal(matchesWatch({ ...item, amount: null }, watch), false);
  assert.equal(matchesWatch({ ...item, title: 'MacBook Pro 64 GB case' }, watch), false);
  assert.equal(matchesWatch({ ...item, title: 'MacBook Pro 64 GB showcase' }, watch), true);
  assert.equal(matchesWatch({ ...item, title: 'MacBook Pro with 16GB' }, watch), false);
  assert.equal(matchesWatch({ ...item, location: 'Makati' }, watch), false);
});

test('validates watcher config and resolves state paths relative to it', t => {
  const root = tempDir(t);
  const configPath = path.join(root, 'bike.json');
  assert.throws(() => loadConfig(root), /Copy watchers.example.json/);
  assert.throws(() => loadConfig(root, configPath), { code: 'ENOENT' });

  const writeConfig = watch => fs.writeFileSync(configPath, JSON.stringify({
    stateFile: 'data/bike-seen.json',
    watches: [watch],
  }));
  writeConfig({ query: 'gravel bike', region: 'manila' });
  assert.equal(loadConfig(root, configPath).stateFile, path.join(root, 'data/bike-seen.json'));

  writeConfig({ query: 'gravel bike', maxPrce: 25000 });
  assert.throws(() => loadConfig(root, configPath), /unknown field "maxPrce"/);
  writeConfig({ query: 'gravel bike', minPrice: 25000, maxPrice: 10000 });
  assert.throws(() => loadConfig(root, configPath), /minPrice exceeds maxPrice/);
});

test('deduplicates legacy seen files and preserves the IDs across writes', t => {
  const stateFile = path.join(tempDir(t), 'seen.json');
  assert.deepEqual([...readSeen(stateFile)], []);
  fs.writeFileSync(stateFile, JSON.stringify([
    { link: 'https://www.facebook.com/marketplace/item/123/?ref=search' },
    { link: 'https://www.facebook.com/marketplace/item/123/' },
  ]));
  assert.deepEqual([...readSeen(stateFile)], ['123']);
  fs.writeFileSync(stateFile, JSON.stringify({ seen: ['123', '456', '456'] }));
  const seen = readSeen(stateFile);
  seen.add('789');
  writeSeen(stateFile, seen);
  assert.deepEqual([...readSeen(stateFile)], ['123', '456', '789']);
  fs.writeFileSync(stateFile, JSON.stringify({ seen: ['invalid'] }));
  assert.throws(() => readSeen(stateFile), /Invalid listing ID/);
});

test('retries Discord rate limits and disables mentions in listing text', async t => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({ wait: url.searchParams.get('wait'), body: JSON.parse(options.body) });
    return requests.length === 1
      ? new Response(null, { status: 429, headers: { 'retry-after': '0.001' } })
      : new Response(null, { status: 200 });
  });
  const notify = discordNotifier('https://discord.com/api/webhooks/123/test-token');
  await notify({
    watch: 'Phones',
    title: 'iPhone @everyone',
    link: 'https://www.facebook.com/marketplace/item/123/',
  });
  assert.equal(requests.length, 2);
  assert.equal(requests[0].wait, 'true');
  assert.deepEqual(requests[0].body.allowed_mentions, { parse: [] });
  assert.deepEqual(requests[1], requests[0]);
});

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');
const { loadConfig, matchesWatch } = require('../../src/utils/watchConfig');
const { discordNotifier, formatMessage } = require('../../src/utils/notifications');

test('release metadata, lockfile and offline CLI version agree', () => {
  const pkg = require('../../package.json');
  const lock = require('../../package-lock.json');
  assert.equal(pkg.private, true);
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[''].version, pkg.version);
  const result = spawnSync(process.execPath, ['src/marketplaceMonitor.js', '--version', '--json'], { encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.deepEqual(JSON.parse(result.stdout), { version: pkg.version });
});

test('example filters: eight labeled positives and eight negatives', () => {
  const { watches } = loadConfig('.', 'watchers.example.json');
  const cases = [
    ['iPhone 15 Pro', 5000, true],
    ['IPHONE 16 PRO MAX', 32000, true],
    ['Apple iPhone-15 Pro 256GB', 17000, true],
    ['New iPhone 16 Pro', 21000, true],
    ['MacBook Pro 36 GB', 60000, true],
    ['MacBook Pro M4 48gb', 75000, true],
    ['MacBook-Pro 64GB', 85000, true],
    ['MacBook Pro 128 GB', 95000, true],
    ['iPhone 15', 10000, false],
    ['iPhone 15 Pro case', 5500, false],
    ['iPhone 16 Pro installment', 6000, false],
    ['iPhone 16 Pro', 4999, false],
    ['MacBook Pro 16 GB', 30000, false],
    ['MacBook Pro Intel 64GB', 40000, false],
    ['MacBook Pro 48 GB', null, false],
    ['MacBook Air 64GB', 35000, false],
  ];
  for (const [title, amount, expected] of cases) {
    assert.equal(watches.some(watch => matchesWatch({ title, amount, location: '' }, watch)), expected, title);
  }
});

test('compatibility fields retain missing prices and OR-of-AND title rules', () => {
  const watch = {
    titleGroups: [['bike', 'red'], ['scooter']], substring: true, exclude: ['repair'],
    minPrice: 5000, allowUnknownPrice: true,
  };
  const match = (title, amount = null) => matchesWatch({ title, amount, location: '' }, watch);
  assert.equal(match('RED roadbike'), true);
  assert.equal(match('scooter'), true);
  assert.equal(match('roadbike'), false);
  assert.equal(match('scooter for repairs'), false);
  assert.equal(match('red bike', 0), false);
});

test('malformed settings and out-of-bounds budgets fail validation', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'settings-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const invalid = [
    { digest: true, maxPerScan: 6 }, { digest: 'true' }, { overflow: 'drop' },
    { delayMs: -1 }, { zeroThreshold: 0 }, { intervalMinutes: 0 }, { timezoneId: 'Invalid/Zone' },
    { locale: '' }, { stateFile: 'watchers.json' }, { stateFile: 3 }, { watches: [] },
    ...[null, { name: ' ' }, { region: 'bad/path' }, { maxNew: 0 }, { minPrice: -1 },
      { scrolls: 6 }, { exclude: [''] }, { titleGroups: [[]] }, { allowUnknownPrice: 1 }]
      .map(watch => ({ watches: [watch && { query: 'bike', ...watch }] })),
  ];
  for (const value of invalid) {
    fs.writeFileSync(path.join(root, 'watchers.json'), JSON.stringify({ watches: [{ query: 'bike' }], ...value }));
    assert.throws(() => loadConfig(root), JSON.stringify(value));
  }
});

test('a full five-item digest stays within Discord limits and keeps every link', () => {
  const items = Array.from({ length: 5 }, (_, i) => ({
    title: 'A'.repeat(3000), location: 'B'.repeat(1000), price: '₱30,000',
    link: `https://www.facebook.com/marketplace/item/1234567890123456789${i}/`,
  }));
  const text = formatMessage(items, true, 100);
  assert.ok(text.length <= 2000);
  for (const { link } of items) assert.ok(text.includes(`<${link}>`));
  assert.throws(() => discordNotifier('https://discord.com.example.org/api/webhooks/1/test'));
});

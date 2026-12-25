const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');
const { checkMarketplace } = require('../src/marketplaceMonitor');
const { readSeen } = require('../src/utils/fileUtils');

test('scans multiple watches, retries failed delivery, and remembers only delivered IDs', async t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'marketplace-test-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const stateFile = path.join(temp, 'seen.json');
  fs.writeFileSync(stateFile, JSON.stringify([
    { link: 'https://www.facebook.com/marketplace/item/100/?ref=search' },
  ]));
  assert.deepEqual([...readSeen(stateFile)], ['100']);

  const browser = await chromium.launch();
  t.after(() => browser.close());
  const makeCard = (id, price, title) => `
    <div><a href="/marketplace/item/${id}/?ref=search">
      <span>${price}</span><span>${title}</span><span>Quezon City, NCR</span>
    </a></div>`;
  t.mock.method(chromium, 'launchPersistentContext', async () => {
    const context = await browser.newContext();
    await context.addCookies(['xs', 'c_user'].map(name => ({ name, value: 'fixture', url: 'https://www.facebook.com/' })));
    await context.route('**/*', async route => {
      const query = new URL(route.request().url()).searchParams.get('query');
      const phone = makeCard(101, '₱25,000', 'iPhone 15 Pro');
      const macbook = makeCard(200, '₱42,999.50', 'MacBook Pro 64 GB');
      const cards = query === 'iphone'
        ? [makeCard(100, '₱26,000', 'iPhone 15 Pro'), phone, phone, makeCard(102, '₱23,000', 'iPhone 15 Pro')]
        : [phone, makeCard(201, '', 'MacBook Pro M1 16GB'), macbook];
      await route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<nav aria-label="Account">Account</nav><main>${cards.join('')}</main>` });
    });
    return context;
  });
  const config = {
    stateFile,
    watches: [
      { name: 'Phones', query: 'iphone', includeAll: ['iphone 15 pro'], maxNew: 1 },
      { name: 'Laptops', query: 'macbook', includeAll: ['macbook pro'], minPrice: 40000 },
    ],
  };
  await assert.rejects(checkMarketplace(config, true, async item => {
    if (item.id === '200') throw new Error('Discord unavailable');
  }), /Discord unavailable/);
  assert.deepEqual([...readSeen(stateFile)], ['100', '101']);

  const delivered = [];
  await checkMarketplace(config, true, async item => delivered.push(item));
  assert.deepEqual(delivered.map(({ id, amount, location }) => ({ id, amount, location })), [
    { id: '102', amount: 23000, location: 'Quezon City, NCR' },
    { id: '200', amount: 42999.5, location: 'Quezon City, NCR' },
  ]);
  assert.deepEqual([...readSeen(stateFile)], ['100', '101', '102', '200']);
});

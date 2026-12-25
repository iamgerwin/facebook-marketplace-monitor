const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { requireMarketplace } = require('../src/browser');
const { extractListings } = require('../src/utils/extraction');

test('public cards require a session; ignore badges, crossed-out prices and unavailable listings', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('**/*', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: `
    <main>
      <a href="/marketplace/item/1"><span>Just listed</span><del><span>₱25,000</span></del>
        <span>₱23,000</span><span>iPhone 15 Pro</span><span>Manila</span></a>
      <a href="/marketplace/item/2"><span>Free</span><span>Chair</span></a>
      <a href="/marketplace/item/3"><span>Sold</span><span>Desk</span></a>
      <a href="/marketplace/item/4"><span>Pending</span><span>Bike</span></a>
    </main>` }));
  await page.goto('https://www.facebook.com/marketplace/');
  await assert.rejects(requireMarketplace(page), { kind: 'login' });
  await page.context().addCookies(['xs', 'c_user'].map(name => ({ name, value: 'expired', url: page.url() })));
  await assert.rejects(requireMarketplace(page), { kind: 'login' });
  assert.deepEqual((await extractListings(page)).map(c => [c.title, c.amount, c.location]),
    [['iPhone 15 Pro', 23000, 'Manila'], ['Chair', 0, '']]);
  await page.goto('https://www.facebook.com/checkpoint/');
  await assert.rejects(requireMarketplace(page), { kind: 'blocked' });
});

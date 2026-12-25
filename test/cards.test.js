const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { requireMarketplace, scanWatch } = require('../src/browser');
const { extractListings } = require('../src/utils/extraction');

test('public cards require a session; ignore badges, crossed-out prices and unavailable listings', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('**/*', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: `
    <nav hidden aria-label="Account">Account</nav><main>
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

test('single-card searches ignore surrounding filters and nested old prices', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(`
    <main>
      <aside><span>Sold</span><span>Manila</span></aside>
      <a href="/marketplace/item/12">
        <div data-testid="listing_price">
          <span style="text-decoration:line-through"><span>₱32,000</span></span>
          <span>₱28,000</span>
        </div>
        <span hidden data-testid="marketplace_listing_title">Wrong title</span>
        <span>Phone</span>
      </a>
    </main>`);
  const [item] = await extractListings(page);
  assert.equal(item.title, 'Phone');
  assert.equal(item.amount, 28000);
  assert.equal(item.location, '');
});

test('scrolling reads a late batch, stops on history and enforces the card limit', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.context().addCookies(['xs', 'c_user'].map(name => ({
    name, value: 'fixture', url: 'https://www.facebook.com/',
  })));
  await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: `
    <nav aria-label="Account">Account</nav><main></main>
    <script>
      const add = id => document.querySelector('main').insertAdjacentHTML('beforeend',
        '<a href="/marketplace/item/' + id + '"><span>Bike ' + id + '</span></a>');
      add(1);
      window.scrollTo = () => setTimeout(() => {
        const n = new URL(location).searchParams.get('query') === 'many' ? 110 : 2;
        for (let i = 2; i <= n; i++) add(i);
      }, 50);
    </script>` }));
  const read = (query, seen = []) => scanWatch(page, { query, scrolls: 1 }, new Set(seen));
  assert.deepEqual((await read('bikes')).map(item => item.id), ['1', '2']);
  assert.deepEqual((await read('bikes', ['1'])).map(item => item.id), ['1']);
  assert.equal((await read('many')).length, 100);
});

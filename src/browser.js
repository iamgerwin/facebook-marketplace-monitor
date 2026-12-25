const { chromium } = require('playwright');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const { searchUrl } = require('./utils/watchConfig');
const { ITEM_SELECTOR, extractListings } = require('./utils/extraction');
const { Failure, log } = require('./utils/operations');
const { writeJson } = require('./utils/fileUtils');

const marketplace = 'https://www.facebook.com/marketplace/';
const hour = 3600000;
const accountSelector = [
  '[aria-label="Account" i]', '[aria-label="Your profile" i]', '[aria-label="Notifications" i]',
  'a[href="/me/"]', 'a[href^="/notifications/"]',
].join(', ');

async function withBrowser(profile, config, headless, run) {
  let context;
  try {
    context = await chromium.launchPersistentContext(profile, {
      headless, locale: config.locale, timezoneId: config.timezoneId,
      handleSIGINT: false, handleSIGTERM: false,
      env: Object.fromEntries(Object.entries(process.env).filter(([key]) =>
        !['DISCORD_WEBHOOK_URL', 'HEALTH_WEBHOOK_URL', 'HEARTBEAT_URL'].includes(key))),
    });
  } catch {
    throw new Failure('failure', 'Browser launch failed; check Chromium installation, display and profile.');
  }
  try {
    return await run(context.pages()[0] || await context.newPage());
  } finally {
    await context.close();
  }
}

function checkAccessUrl(url) {
  if (/\/(checkpoint|challenge|two_step_verification|recover)\b/i.test(url.pathname)) {
    throw new Failure('blocked', 'Facebook checkpoint; owner must verify in login. Pause scans.', 6 * hour);
  }
  if (/^\/login\b/i.test(url.pathname) || url.searchParams.has('login_page')) {
    throw new Failure('login', 'Signed out; owner should run npm run login.');
  }
}

async function requireMarketplace(page) {
  const url = new URL(page.url());
  checkAccessUrl(url);
  const cookies = await page.context().cookies(marketplace);
  if (url.origin !== new URL(marketplace).origin || !/^\/marketplace(?:\/|$)/.test(url.pathname) ||
      !cookies.some(c => c.name === 'c_user' && c.value) ||
      !cookies.some(c => c.name === 'xs' && c.value) ||
      await page.locator('input[name=email]:visible,input[type=password]:visible').count() ||
      !(await page.locator(accountSelector).filter({ visible: true }).count())) {
    throw new Failure('login', 'Signed out or Marketplace unavailable; owner should run npm run login.');
  }
}

async function navigate(page, url, sleep = delay) {
  for (let attempt = 0; attempt < 3; attempt++) {
    let response;
    try {
      response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    } catch (error) {
      if (error.name !== 'TimeoutError') throw error;
    }
    // A checkpoint can itself time out or return a 5xx. Never reload it.
    const current = new URL(page.url());
    checkAccessUrl(current);
    const status = response?.status();
    if (status === 429 || status === 403) {
      const seconds = response.headers()['retry-after'];
      const retry = Number(seconds) * 1000 || Date.parse(seconds) - Date.now();
      throw new Failure('blocked', `Facebook HTTP ${status}; pause scans and check access.`,
        Math.max(6 * hour, Number.isFinite(retry) ? retry : 0));
    }
    if (status && status < 500) {
      if (!response.ok()) throw new Failure('failure', `Facebook HTTP ${status}; check region and search.`);
      if (current.pathname.startsWith('/marketplace')) {
        await page.locator(accountSelector).filter({ visible: true }).first().waitFor({ state: 'visible', timeout: 5000 })
          .catch(error => { if (error.name !== 'TimeoutError') throw error; });
      }
      return requireMarketplace(page);
    }
    if (attempt === 2) throw new Failure('failure', `Facebook ${status ? `HTTP ${status}` : 'timeout'}; check connectivity.`);
    await sleep(1000 * 2 ** attempt);
  }
}

async function session(page, login) {
  if (login) {
    if (!process.stdin.isTTY) throw new Failure('login', 'Use an interactive terminal for login.');
    await page.goto(marketplace, { waitUntil: 'domcontentloaded' });
    log('Complete sign-in and verification in Chromium, then press Enter.');
    try {
      await once(process.stdin, 'data');
    } finally {
      process.stdin.pause();
    }
  }
  await navigate(page, marketplace);
  return { session: 'signed in' };
}

async function scanWatch(page, watch, seen, debugFile) {
  await navigate(page, searchUrl(watch));
  const links = page.locator(ITEM_SELECTOR);
  try {
    await links.filter({ visible: true }).first().waitFor({ state: 'visible', timeout: 15000 });
  } catch (error) {
    if (error.name !== 'TimeoutError') throw error;
  }
  const items = new Map();
  for (let round = 0; ; round++) {
    let count = await links.count();
    let stable = 0;
    for (let i = 0; i < 10 && stable < 2; i++) {
      await delay(300);
      const next = await links.count();
      stable = next === count ? stable + 1 : 0;
      count = next;
    }
    await requireMarketplace(page);
    const before = items.size;
    const cards = await extractListings(page);
    for (const card of cards) {
      items.set(card.id, card);
      if (items.size >= 100) {
        log('Reached 100-card limit.');
        return [...items.values()];
      }
    }
    if (items.size === before || cards.some(card => seen.has(card.id))) break;
    if (round >= (watch.scrolls ?? 1)) {
      log('Reached scroll limit.');
      break;
    }
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  }
  if (!items.size && debugFile) {
    // Capture shape only: no account text, hrefs, cookies or page dumps.
    writeJson(debugFile, await links.evaluateAll(nodes => nodes.slice(0, 5).map(node =>
      [...node.querySelectorAll('*')].map(child => child.tagName))));
  }
  return [...items.values()];
}

module.exports = { withBrowser, session, navigate, requireMarketplace, scanWatch };

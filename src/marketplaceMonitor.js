const { chromium } = require('playwright');
const { once } = require('node:events');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { setTimeout: delay } = require('node:timers/promises');
const { loadConfig, searchUrl, matchesWatch } = require('./utils/watchConfig');
const { readSeen, writeSeen } = require('./utils/fileUtils');
const { ITEM_SELECTOR, extractListings } = require('./utils/extraction');
const { alertNewItems, logNextRun, discordNotifier } = require('./utils/notifications');

const ROOT = path.join(__dirname, '..');
const PROFILE_DIR = path.join(ROOT, 'user_data_dir');
const MARKETPLACE = 'https://www.facebook.com/marketplace/';

class LoginRequired extends Error {}

async function openProfile(headless) {
  return chromium.launchPersistentContext(PROFILE_DIR, { headless });
}

async function login() {
  if (!process.stdin.isTTY) throw new Error('Run npm run login in an interactive terminal.');
  const context = await openProfile(false);
  try {
    const page = context.pages()[0] || await context.newPage();
    await page.goto(MARKETPLACE, { waitUntil: 'domcontentloaded' });
    console.log('Sign in to Facebook in Chromium. Once Marketplace is visible, press Enter here.');
    process.stdin.resume();
    await once(process.stdin, 'data');
  } finally {
    process.stdin.pause();
    await context.close();
  }
}

async function requireMarketplace(page) {
  const url = new URL(page.url());
  if (
    /\/(?:login(?:\.php)?|checkpoint|recover)(?:\/|$)/i.test(url.pathname) ||
    url.searchParams.get('login_page') ||
    await page.locator('input[name="email"], input[name="pass"], input[type="password"]').first().isVisible()
  ) {
    throw new LoginRequired('Facebook requires sign-in or verification. Run npm run login and try again.');
  }
}

async function scanWatch(page, watch) {
  const response = await page.goto(searchUrl(watch), { waitUntil: 'domcontentloaded' });
  await requireMarketplace(page);
  if (response && !response.ok()) {
    throw new Error(`${watch.name}: Facebook returned HTTP ${response.status()}.`);
  }

  try {
    await page.locator(ITEM_SELECTOR).first().waitFor({ state: 'visible', timeout: 15000 });
  } catch (error) {
    if (error.name !== 'TimeoutError') throw error;
    await requireMarketplace(page);
    console.warn(`${watch.name}: No listing cards appeared. Check the search or Marketplace access in the browser.`);
    return [];
  }

  const listings = await extractListings(page);
  if (!listings.length) {
    console.warn(`${watch.name}: Listing links appeared, but no listing titles could be extracted.`);
  }
  return listings;
}

async function checkMarketplace(config, headless, notify) {
  const context = await openProfile(headless);
  try {
    const seen = readSeen(config.stateFile);
    const page = context.pages()[0] || await context.newPage();
    const pending = new Map();
    for (const watch of config.watches) {
      const listings = await scanWatch(page, watch);
      const matches = listings.filter(item =>
        !seen.has(item.id) && !pending.has(item.id) && matchesWatch(item, watch)
      );
      const selected = matches.slice(0, watch.maxNew);
      console.log(`${watch.name}: ${listings.length} scanned, ${matches.length} unseen matches, ${selected.length} selected.`);
      for (const item of selected) pending.set(item.id, { ...item, watch: watch.name });
    }

    const delivered = [];
    try {
      for (const item of pending.values()) {
        if (notify) await notify(item);
        seen.add(item.id);
        delivered.push(item);
      }
    } finally {
      if (delivered.length) {
        alertNewItems(delivered);
        writeSeen(config.stateFile, seen);
      }
    }
  } finally {
    await context.close();
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      config: { type: 'string' },
      once: { type: 'boolean' },
      headed: { type: 'boolean' },
      login: { type: 'boolean' },
    },
  });
  if (values.login) return login();

  const config = loadConfig(ROOT, values.config);
  const notify = discordNotifier(process.env.DISCORD_WEBHOOK_URL);
  while (true) {
    try {
      await checkMarketplace(config, !values.headed, notify);
    } catch (error) {
      if (values.once || error instanceof LoginRequired) throw error;
      console.error(`Scan failed: ${error.message}`);
    }
    if (values.once) return;
    logNextRun(new Date(), config.intervalMs);
    await delay(config.intervalMs);
  }
}

if (require.main === module) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { checkMarketplace };

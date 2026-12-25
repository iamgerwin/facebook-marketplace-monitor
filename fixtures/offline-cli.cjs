// Loaded only by the CLI subprocess tests. Never open a persistent user profile.
const fs = require('node:fs');
const { once } = require('node:events');
const { chromium } = require('playwright');
const { SCENARIO, EVENT_FILE } = process.env;

function record(event) {
  fs.appendFileSync(EVENT_FILE, `${JSON.stringify(event)}\n`);
}

global.fetch = async (url, options) => {
  const target = new URL(url);
  if (target.hostname === 'heartbeat.invalid') {
    record({ type: 'heartbeat' });
    return new Response(null, { status: 200 });
  }
  const type = target.pathname.includes('/webhooks/1/') ? 'listing' : 'health';
  record({ type, ...JSON.parse(options.body) });
  if (type === 'listing' && SCENARIO === 'terminate') {
    const received = once(process, 'SIGTERM');
    process.kill(process.pid, 'SIGTERM');
    await received;
  }
  return new Response(null, { status: type === 'listing' && SCENARIO === 'reject' ? 401 : 200 });
};

chromium.launchPersistentContext = async (_, options) => {
  record({ type: 'launch', secrets: Object.keys(options.env).filter(key => /WEBHOOK_URL|HEARTBEAT_URL/.test(key)) });
  if (SCENARIO === 'launch-error') throw new Error('fixture-secret');
  const browser = await chromium.launch({ env: options.env });
  const context = await browser.newContext({ serviceWorkers: 'block' });
  if (SCENARIO !== 'public') {
    await context.addCookies(['c_user', 'xs'].map(name => ({
      name, value: 'fixture-secret', url: 'https://www.facebook.com/',
    })));
  }
  await context.route('**/*', route => {
    const query = new URL(route.request().url()).searchParams.get('query');
    const status = SCENARIO === 'block' ? 403 : query === 'missing' ? 404 : 200;
    return route.fulfill({ status, contentType: 'text/html; charset=utf-8', body: `
      <nav aria-label="Account">Account</nav>
      <main><a href="/marketplace/item/123/"><span>₱7,000</span><span>Blue bike</span></a></main>` });
  });
  return { pages: () => context.pages(), newPage: () => context.newPage(), close: () => browser.close() };
};

const { setTimeout: delay } = require('node:timers/promises');

// Notification helpers for the console and Discord.
const COLORS = {
  reset: '\x1b[0m', bright: '\x1b[1m', dim: '\x1b[2m', underscore: '\x1b[4m', blink: '\x1b[5m', reverse: '\x1b[7m', hidden: '\x1b[8m',
  black: '\x1b[30m', red: '\x1b[31m', green: '\x1b[32m', yellow: '\x1b[33m', blue: '\x1b[34m', magenta: '\x1b[35m', cyan: '\x1b[36m', white: '\x1b[37m',
};

function alertNewItems(newItems) {
  if (!newItems.length) return;
  console.log(COLORS.bright + COLORS.green + '\n=== ALERT! NEW MARKETPLACE ITEMS FOUND! ===' + COLORS.reset);
  newItems.forEach(item => {
    const priceColor = COLORS.yellow;
    const titleColor = COLORS.bright + COLORS.cyan;
    const locationColor = COLORS.magenta;
    const linkColor = COLORS.underscore + COLORS.blue;
    let info =
      priceColor + (item.price || '') + COLORS.reset + '\n' +
      titleColor + (item.title || 'No Title') + COLORS.reset + '\n' +
      locationColor + 'Location: ' + (item.location || 'No Location') + COLORS.reset + '\n' +
      linkColor + (item.link || '') + COLORS.reset + '\n';
    console.log(info);
  });
  console.log(COLORS.reset);
}

function logNextRun(now, intervalMs) {
  const next = new Date(now.getTime() + intervalMs);
  const fmt = d => d.toLocaleString('en-US', { hour12: false });
  console.log(`done checking marketplace ${fmt(now)} , will run next ${fmt(next)}`);
}

function discordNotifier(webhook) {
  if (!webhook) return null;
  let url;
  try {
    url = new URL(webhook);
    if (url.origin !== 'https://discord.com' || url.username || url.password ||
      !/^\/api(?:\/v\d+)?\/webhooks\/\d+\/[\w-]+\/?$/.test(url.pathname)) {
      throw new Error();
    }
  } catch {
    throw new Error('DISCORD_WEBHOOK_URL must be a Discord channel webhook URL.');
  }
  url.search = '?wait=true';
  url.hash = '';

  return async item => {
    const content = [
      item.watch.slice(0, 150),
      item.title.slice(0, 1000),
      [item.price, item.location].filter(Boolean).join(' | ').slice(0, 350),
      `<${item.link}>`,
    ].filter(Boolean).join('\n');
    const post = async () => {
      try {
        return await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
          redirect: 'error',
          signal: AbortSignal.timeout(15000),
        });
      } catch {
        throw new Error('Could not reach Discord. Undelivered listings will be eligible on the next scan.');
      }
    };
    let response = await post();
    const retrySeconds = Number(response.headers.get('retry-after'));
    if (response.status === 429 && retrySeconds > 0 && retrySeconds <= 30) {
      await response.body?.cancel();
      await delay(Math.ceil(retrySeconds * 1000));
      response = await post();
    }
    await response.body?.cancel();
    if (!response.ok) {
      throw new Error(`Discord returned HTTP ${response.status}. Undelivered listings will be eligible on the next scan.`);
    }
  };
}

module.exports = { alertNewItems, logNextRun, discordNotifier };

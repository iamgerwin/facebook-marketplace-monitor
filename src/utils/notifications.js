const { setTimeout: delay } = require('node:timers/promises');

function formatMessage(items, digest = false, total = 0) {
  const lines = digest ? [`Marketplace • ${total} scanned • ${items.length} new`] : [];
  for (const [index, item] of items.entries()) {
    const detail = [item.price || 'Price unknown', item.location || 'Location unknown', item.note]
      .filter(Boolean).join(' | ').slice(0, digest ? 100 : 350);
    lines.push(digest ? `${index + 1}.` : item.watch.slice(0, 150),
      item.title.slice(0, digest ? 145 : 1000), detail, `<${item.link}>`);
  }
  return lines.join('\n');
}

function discordNotifier(webhook, sleep = delay) {
  if (!webhook) return null;
  let url;
  try {
    url = new URL(webhook);
    if (!/^https:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com$/.test(url.origin) ||
        url.username || url.password || !/^\/api(?:\/v\d+)?\/webhooks\/\d+\/[\w-]+\/?$/.test(url.pathname)) {
      throw new Error();
    }
  } catch {
    throw new Error('Check Discord webhook configuration.');
  }
  url.searchParams.set('wait', 'true');
  url.hash = '';
  return async message => {
    const content = typeof message === 'string' ? message : formatMessage([message]);
    if (content.length > 2000) throw new Error('Discord message too long.');
    for (let attempt = 0; ; attempt++) {
      let response;
      try {
        response = await fetch(url, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
          redirect: 'error', signal: AbortSignal.timeout(15000),
        });
      } catch {
        if (attempt) throw new Error('Could not reach Discord.');
      }
      await response?.body?.cancel();
      if (response?.ok) return;
      const status = response?.status;
      const retry = Number(response?.headers.get('retry-after'));
      if (!attempt && (!response || status >= 500)) await sleep(1000);
      else if (!attempt && status === 429 && retry > 0 && retry <= 30) await sleep(Math.ceil(retry * 1000));
      else throw Object.assign(new Error(`Discord returned HTTP ${status}.`), { status });
    }
  };
}

module.exports = { discordNotifier, formatMessage };

const path = require('node:path');
const { parseArgs } = require('node:util');
const { setTimeout: delay } = require('node:timers/promises');
const { loadConfig } = require('./utils/watchConfig');
const { discordNotifier } = require('./utils/notifications');
const { writeJson } = require('./utils/fileUtils');
const { codes, Failure, log, lock, readHealth, report, heartbeat } = require('./utils/operations');
const { withBrowser, session } = require('./browser');
const { scan } = require('./scan');

const root = path.resolve(__dirname, '..');
const profile = path.resolve(process.env.PROFILE_DIR || path.join(root, 'user_data_dir'));
const commands = ['login', 'session', 'test-notification', 'check-config', 'dry-run', 'baseline'];
const flags = [...commands, 'once', 'headed', 'help', 'json', 'debug'];
const help = `node src/marketplaceMonitor.js [--config FILE] [--once] [--headed] [--json] [--debug]
Choose one: ${commands.map(name => `--${name}`).join(' | ')}
Default: repeat scans. --dry-run previews once; --baseline records matches without posting.`;

async function checkMarketplace(config, headless, notify, options) {
  return withBrowser(profile, config, headless, page => scan(page, config, notify, options));
}

function configuration(file) {
  try {
    return loadConfig(root, file);
  } catch (error) {
    throw new Failure('config', error.code === 'ENOENT' ? error.message :
      'Invalid config; check JSON, fields, types and permissions against watchers.example.json.');
  }
}

async function cycle(args, signal) {
  const release = lock(profile);
  const file = `${profile}.health.json`;
  const scheduled = !commands.some(key => args[key]);
  let health;
  let alert;
  let unlock;
  try {
    if (args.login && !process.stdin.isTTY) throw new Failure('login', 'Use an interactive terminal for login.');
    try {
      if (scheduled) alert = discordNotifier(process.env.HEALTH_WEBHOOK_URL || process.env.DISCORD_WEBHOOK_URL);
      health = readHealth(file);
    } catch {
      throw new Failure('config', 'Check health webhook and health state permissions or JSON.');
    }
    const config = (args.login || args.session) && !args.config ? {} : configuration(args.config);
    if (args.login || args.session) {
      const result = await withBrowser(profile, config, !(args.login || args.headed), page => session(page, args.login));
      return { result };
    }
    unlock = lock(config.stateFile);
    if (health.until > Date.now()) throw new Failure('blocked', 'Cooldown active; wait before retrying scans.');
    let notify;
    if (scheduled) {
      try {
        notify = discordNotifier(process.env.DISCORD_WEBHOOK_URL);
      } catch {
        throw new Failure('config', 'Check DISCORD_WEBHOOK_URL.');
      }
    }
    const result = await checkMarketplace(config, !args.headed, notify && (async message => {
      try {
        await notify(message);
      } catch (error) {
        throw Object.assign(new Failure('delivery', 'Discord delivery failed; check webhook and connectivity.'), { status: error.status });
      }
    }), {
      dry: args['dry-run'], baseline: args.baseline, debug: args.debug,
      json: args.json, signal, zeros: health.zeros,
      cooldown(ms) {
        if (!args['dry-run']) {
          health.until = Date.now() + ms;
          writeJson(file, health);
        }
      },
    });
    if (scheduled) {
      await heartbeat(process.env.HEARTBEAT_URL);
      await report(file, health, null, alert);
    }
    return { result, interval: config.intervalMs };
  } catch (error) {
    const problem = error instanceof Failure ? error : new Failure('failure', 'Operation failed; check browser, profile and state permissions.');
    if (scheduled && problem.kind !== 'locked') {
      try {
        if (health) await report(file, health, problem, alert);
        else if (alert) await alert(problem.message);
      } catch {
        log('Health notification or state write failed; check Discord and disk.');
      }
    }
    throw problem;
  } finally {
    unlock?.();
    release();
  }
}

async function main() {
  const options = Object.fromEntries(flags.map(key => [key, { type: 'boolean' }]));
  let args;
  try {
    args = parseArgs({ options: { ...options, config: { type: 'string' } } }).values;
    if (commands.filter(key => args[key]).length > 1) throw new Error();
  } catch {
    throw new Failure('config', 'Invalid arguments. See --help.');
  }
  if (args.help) return console.log(args.json ? JSON.stringify({ help }) : help);
  if (args['check-config']) {
    const config = configuration(args.config);
    return console.log(JSON.stringify({ valid: true, watches: config.watches.length }));
  }
  if (args['test-notification']) {
    try {
      const post = discordNotifier(process.env.DISCORD_WEBHOOK_URL);
      if (!post) throw new Error();
      await post('Marketplace test notification');
      return console.log(JSON.stringify({ delivered: true }));
    } catch {
      throw new Failure('delivery', 'Test failed; check DISCORD_WEBHOOK_URL and connectivity.');
    }
  }
  const controller = new AbortController();
  if (!args.login) for (const name of ['SIGINT', 'SIGTERM']) process.on(name, () => controller.abort());
  while (!controller.signal.aborted) {
    const { result, interval } = await cycle(args, controller.signal);
    if (args.json || result.session || args['dry-run'] || args.baseline) console.log(JSON.stringify(result));
    if (args.once || commands.some(key => args[key])) return;
    await delay(interval, undefined, { signal: controller.signal }).catch(() => {});
  }
}

if (require.main === module) {
  process.umask(0o077);
  main().catch(error => {
    const problem = error instanceof Failure ? error : new Failure('failure', 'Startup failed; check profile path and permissions.');
    log(problem.message);
    process.exitCode = codes[problem.kind];
    if (process.argv.includes('--json')) console.log(JSON.stringify({
      error: problem.kind, message: problem.message, result: problem.result, exit: process.exitCode,
    }));
  });
}

module.exports = { checkMarketplace };

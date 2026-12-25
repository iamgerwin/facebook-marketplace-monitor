const path = require('node:path');
const { parseArgs } = require('node:util');
const { setTimeout: delay } = require('node:timers/promises');
const { loadConfig } = require('./utils/watchConfig');
const { discordNotifier } = require('./utils/notifications');
const { writeJson } = require('./utils/fileUtils');
const { codes, Failure, log, lock, readHealth, report, completeScan, validateHeartbeat } = require('./utils/operations');
const { version } = require('../package.json');
const { withBrowser, session } = require('./browser');
const { scan, loadHistory } = require('./scan');

const root = path.resolve(__dirname, '..');
const profile = path.resolve(process.env.PROFILE_DIR || path.join(root, 'user_data_dir'));
const commands = ['login', 'session', 'test-notification', 'check-config', 'dry-run', 'baseline'];
const flags = [...commands, 'once', 'headed', 'help', 'version', 'json', 'debug', 'require-state'];
const help = `Marketplace Monitor ${version}
node src/marketplaceMonitor.js [--config FILE] [--once] [--headed] [--json] [--debug] [--require-state]
Choose one: ${commands.map(name => `--${name}`).join(' | ')}
Default: repeat scans. --dry-run previews once; --baseline records matches without posting.
--check-config --require-state validates the import and counts IDs offline.
--test-notification posts to Discord. --version prints the installed version.`;

async function checkMarketplace(config, headless, notify, options = {}) {
  const seen = loadHistory(config, options.requireState);
  return withBrowser(profile, config, headless, page => scan(page, config, notify, { ...options, seen }));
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
    if (!args.login && health.until > Date.now()) throw new Failure('blocked', 'Cooldown active; wait before retrying scans.');
    if (args.login || args.session) {
      const result = await withBrowser(profile, config, !(args.login || args.headed), page => session(page, args.login));
      return { result };
    }
    unlock = lock(config.stateFile);
    let notify;
    if (scheduled) {
      validateHeartbeat(process.env.HEARTBEAT_URL);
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
        const status = Number.isInteger(error.status) ? ` (HTTP ${error.status})` : '';
        throw Object.assign(new Failure('delivery', `Discord delivery failed${status}; check webhook and connectivity.`), { status: error.status });
      }
    }), {
      dry: args['dry-run'], baseline: args.baseline, debug: args.debug,
      json: args.json, signal, health, requireState: args['require-state'],
      cooldown(ms) {
        if (!args['dry-run']) {
          health.until = Date.now() + ms;
          writeJson(file, health);
        }
      },
    });
    if (scheduled) {
      await completeScan(file, health, alert, process.env.HEARTBEAT_URL);
    }
    return { result, interval: config.intervalMs };
  } catch (error) {
    const problem = error instanceof Failure ? error : new Failure('failure', 'Operation failed; check browser, profile and state permissions.');
    if ((args.session || args.login) && health && problem.retryMs) {
      health.until = Math.max(health.until ?? 0, Date.now() + problem.retryMs);
      writeJson(file, health);
    }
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
    if (commands.filter(key => args[key]).length > 1 || args.config?.trim() === '') throw new Error();
  } catch {
    throw new Failure('config', 'Invalid arguments. See --help.');
  }
  if (args.help) return console.log(args.json ? JSON.stringify({ help }) : help);
  if (args.version) return console.log(args.json ? JSON.stringify({ version }) : version);
  if (args['check-config']) {
    const config = configuration(args.config);
    const seen = args['require-state'] ? loadHistory(config, true).size : undefined;
    return console.log(JSON.stringify({ valid: true, watches: config.watches.length, seen }));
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

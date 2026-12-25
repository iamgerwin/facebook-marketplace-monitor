const fs = require('node:fs');
const path = require('node:path');
const { writeJson } = require('./fileUtils');

const codes = { failure: 1, partial: 2, login: 3, blocked: 4, config: 5, locked: 6, delivery: 7 };
class Failure extends Error {
  constructor(kind, message, retryMs) {
    super(message);
    this.kind = kind;
    this.retryMs = retryMs;
  }
}

function log(message) {
  console.error(`${new Date().toISOString()} ${message}`);
}

// SQLite's OS locks disappear on process death. Keep the empty database:
// unlinking it would let another process lock a different inode.
function lock(resource) {
  const { DatabaseSync } = require('node:sqlite');
  const file = `${resource}.lock`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  try {
    db.exec('BEGIN EXCLUSIVE');
  } catch (error) {
    db.close();
    if (error.errcode === 5) throw new Failure('locked', 'Profile or state busy; wait for the other process.');
    throw error;
  }
  return () => db.close();
}

function readHealth(file) {
  if (!fs.existsSync(file)) return { zeros: {} };
  const health = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!health?.zeros || typeof health.zeros !== 'object') throw new Error('Invalid health state');
  return health;
}

async function report(file, health, problem, notify) {
  const now = Date.now();
  if (problem?.retryMs) health.until = now + problem.retryMs;
  const recovering = !problem && health.alert;
  const send = notify && (recovering || (problem &&
    (health.alert !== problem.kind || now - health.sent >= 6 * 3600000)));
  writeJson(file, health);
  if (send) {
    try {
      await notify(recovering ? 'Marketplace recovered: successful scan.' : `Marketplace: ${problem.message.slice(0, 1900)}`);
    } catch {
      throw new Failure('delivery', 'Health notification failed; check Discord connectivity.');
    }
    health.alert = problem?.kind;
    health.sent = now;
    writeJson(file, health);
  }
}

async function heartbeat(endpoint) {
  if (!endpoint) return;
  try {
    const url = new URL(endpoint);
    if (url.protocol !== 'https:') throw new Error();
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10000) });
    await response.body?.cancel();
    if (!response.ok) throw new Error();
  } catch {
    throw new Failure('failure', 'Heartbeat failed; check the external monitor.');
  }
}

module.exports = { Failure, codes, log, lock, readHealth, report, heartbeat };

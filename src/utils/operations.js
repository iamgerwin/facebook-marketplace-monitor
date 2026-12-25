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
  if (!health?.zeros || typeof health.zeros !== 'object' || Array.isArray(health.zeros) ||
      Object.values(health.zeros).some(value => !Number.isSafeInteger(value) || value < 0) ||
      (health.deferred !== undefined && (!Array.isArray(health.deferred) ||
        !health.deferred.every(id => typeof id === 'string' && /^\d+$/.test(id)))) ||
      (health.until !== undefined && (!Number.isFinite(health.until) || health.until < 0)) ||
      (health.alert !== undefined && (typeof health.alert !== 'string' || !Number.isFinite(health.sent)))) {
    throw new Error('Invalid health state');
  }
  return health;
}

async function report(file, health, problem, notify) {
  const now = Date.now();
  if (problem?.retryMs) health.until = now + problem.retryMs;
  const recovering = !problem && health.alert;
  const cause = problem?.causeKey ?? problem?.kind;
  const send = notify && (recovering || (problem &&
    (health.alert !== cause || now - health.sent >= 6 * 3600000)));
  writeJson(file, health);
  if (send) {
    try {
      await notify(recovering ? 'Marketplace recovered: successful scan.' : `Marketplace: ${problem.message.slice(0, 1900)}`);
    } catch {
      throw new Failure('delivery', 'Health notification failed; check Discord connectivity.');
    }
    health.alert = cause;
    health.sent = now;
    writeJson(file, health);
  }
}

function validateHeartbeat(endpoint) {
  if (!endpoint) return;
  try {
    const url = new URL(endpoint);
    if (url.protocol === 'https:' && !url.username && !url.password) return;
  } catch {
    // Keep invalid URLs and their secret path segments out of logs.
  }
  throw new Failure('config', 'Set HEARTBEAT_URL to an HTTPS success URL without embedded credentials.');
}

async function heartbeat(endpoint) {
  if (!endpoint) return;
  validateHeartbeat(endpoint);
  try {
    const response = await fetch(endpoint, { redirect: 'error', signal: AbortSignal.timeout(10000) });
    await response.body?.cancel();
    if (!response.ok) throw new Error();
  } catch {
    throw Object.assign(new Failure('failure', 'Heartbeat failed; check the external monitor.'), { causeKey: 'heartbeat' });
  }
}

async function completeScan(file, health, notify, endpoint) {
  // A heartbeat outage must actually end before announcing its recovery.
  const retryHeartbeat = health.alert === 'heartbeat';
  if (retryHeartbeat) await heartbeat(endpoint);
  await report(file, health, null, notify);
  if (!retryHeartbeat) await heartbeat(endpoint);
}

module.exports = { Failure, codes, log, lock, readHealth, report, completeScan, validateHeartbeat };

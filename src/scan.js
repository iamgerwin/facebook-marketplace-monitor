const { setTimeout: delay } = require('node:timers/promises');
const { matchesWatch } = require('./utils/watchConfig');
const { readSeen, writeSeen } = require('./utils/fileUtils');
const { Failure, log } = require('./utils/operations');
const { formatMessage } = require('./utils/notifications');
const { scanWatch } = require('./browser');

function save(file, ids) {
  try {
    writeSeen(file, ids);
  } catch {
    throw new Failure('failure', 'Cannot save seen state; check permissions and disk space before resuming.');
  }
}

async function scan(page, config, notify, options = {}) {
  const { dry, baseline, signal, zeros = {}, read = scanWatch } = options;
  const { stateFile, digest, watches } = config;
  let seen;
  try {
    seen = readSeen(stateFile);
  } catch {
    throw new Failure('config', 'Invalid seen state; validate or restore its backup.');
  }
  const matches = new Map();
  const selected = [];
  const failures = [];
  const counts = [];
  let total = 0;
  let stop;
  for (const [index, watch] of watches.entries()) {
    if (signal?.aborted) break;
    if (index && config.delayMs) await delay(config.delayMs * (1 + Math.random()));
    if (signal?.aborted) break;
    let cards;
    try {
      cards = await read(page, watch, seen, options.debug && !dry && `${stateFile}.${index}.debug.json`);
    } catch (error) {
      const reason = error instanceof Failure ? error : new Failure('failure', 'Page load or extraction failed; check browser.');
      failures.push(`Watch ${index + 1}: ${reason.message}`);
      if (['login', 'blocked'].includes(reason.kind)) {
        stop = reason;
        break;
      }
      continue;
    }
    total += cards.length;
    zeros[index] = cards.length ? 0 : (zeros[index] || 0) + 1;
    if (zeros[index] >= (config.zeroThreshold ?? 3)) failures.push(`Watch ${index + 1}: repeated empty results; check filters and markup.`);
    let taken = 0;
    for (const item of cards) {
      if (seen.has(item.id) || matches.has(item.id) || !matchesWatch(item, watch)) continue;
      const candidate = { ...item, watch: watch.name };
      if (watch.ramOptions?.length && /macbook/i.test(item.title) &&
          !watch.ramOptions.some(ram => item.title.toLowerCase().includes(ram.toLowerCase()))) {
        candidate.note = 'RAM unspecified';
      }
      matches.set(item.id, candidate);
      if (taken >= (watch.maxNew ?? Infinity) || selected.length >= (config.maxPerScan ?? 5)) continue;
      selected.push(candidate);
      taken++;
    }
    counts.push({ watch: index + 1, cards: cards.length, selected: taken });
    log(`Watch ${index + 1}: ${cards.length} readable cards, ${taken} selected.`);
  }
  if (!total) failures.push('No readable cards; check Marketplace access and extraction.');
  if (stop?.retryMs && options.cooldown) options.cooldown(stop.retryMs);
  const result = { counts, total, matches: matches.size, selected, delivered: 0 };
  if (!dry && !signal?.aborted) {
    // Exercise the same atomic replacement path before the first external post.
    save(stateFile, seen);
    const batches = digest ? (selected.length || (config.postEmpty && !failures.length) ? [selected] : [])
      : selected.map(item => [item]);
    let rejected = false;
    if (!baseline) {
      for (const batch of batches) {
        if (signal?.aborted) break;
        try {
          if (notify) await notify(digest ? formatMessage(batch, true, total) : batch[0]);
          else if (!options.json) for (const item of batch) console.log(new Date().toISOString(), JSON.stringify(item));
        } catch (error) {
          if (error.status !== 400 || digest) throw error;
          rejected = true;
          log('Discord rejected listing (400); skipping it for this run.');
          continue;
        }
        for (const item of batch) seen.add(item.id);
        save(stateFile, seen);
        result.delivered += batch.length;
      }
    }
    if (rejected) throw new Failure('delivery', 'Discord rejected a listing; inspect message formatting.');
    if (!signal?.aborted && (baseline || config.overflow === 'discard')) {
      for (const id of matches.keys()) seen.add(id);
      save(stateFile, seen);
    }
  }
  if (signal?.aborted) throw new Failure('failure', 'Interrupted; check schedule.');
  if (failures.length) {
    const error = stop || new Failure(total ? 'partial' : 'failure', failures.join(' '));
    throw Object.assign(error, { result });
  }
  return result;
}

module.exports = { scan };

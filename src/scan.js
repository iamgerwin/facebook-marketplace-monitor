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

function loadHistory(config, required) {
  try {
    return readSeen(config.stateFile, required);
  } catch {
    throw new Failure('config', 'Missing or invalid seen state; check stateFile or restore the verified backup.');
  }
}

async function scan(page, config, notify, options = {}) {
  const { dry, baseline, signal, health = { zeros: {} }, read = scanWatch } = options;
  const { zeros } = health;
  const { stateFile, digest, watches } = config;
  const seen = options.seen ?? loadHistory(config, options.requireState);
  const matches = new Map();
  const selected = [];
  const failures = [];
  const counts = [];
  let total = 0;
  let stop;
  for (const [index, watch] of watches.entries()) {
    if (signal?.aborted) break;
    if (index && config.delayMs) {
      try {
        await delay(config.delayMs * (1 + Math.random()), undefined, { signal });
      } catch (error) {
        if (signal?.aborted) break;
        throw error;
      }
    }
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
    const count = { watch: index + 1, cards: cards.length, selected: 0 };
    counts.push(count);
    for (const item of cards) {
      if (seen.has(item.id) || matches.has(item.id) || !matchesWatch(item, watch)) continue;
      const candidate = { ...item, watch: watch.name };
      if (watch.ramOptions?.length && /macbook/i.test(item.title) &&
          !watch.ramOptions.some(ram => item.title.toLowerCase().includes(ram.toLowerCase()))) {
        candidate.note = 'RAM unspecified';
      }
      matches.set(item.id, { candidate, count, limit: watch.maxNew ?? Infinity });
    }
  }
  // Give other matches a turn even when one rejected listing fills the whole cap.
  // Retry deferred items in queue order after fresh candidates, without marking them seen.
  const deferred = new Set((health.deferred ?? []).filter(id => matches.has(id)));
  function select({ candidate, count, limit }) {
    if (count.selected >= limit || selected.length >= (config.maxPerScan ?? 5)) return;
    selected.push(candidate);
    count.selected++;
  }
  for (const [id, match] of matches) {
    if (!deferred.has(id)) select(match);
  }
  for (const id of deferred) select(matches.get(id));
  for (const count of counts) {
    log(`Watch ${count.watch}: ${count.cards} readable cards, ${count.selected} selected.`);
  }
  if (!total) failures.push('No readable cards; check Marketplace access and extraction.');
  if (stop?.retryMs && options.cooldown) options.cooldown(stop.retryMs);
  const result = { counts, total, matches: matches.size, selected, delivered: 0 };
  if (baseline && !dry && !signal?.aborted && !failures.length) {
    for (const id of matches.keys()) seen.add(id);
    save(stateFile, seen);
  }
  if (!dry && !baseline && !signal?.aborted) {
    const batches = digest ? (selected.length || (config.postEmpty && !failures.length) ? [selected] : [])
      : selected.map(item => [item]);
    // Exercise the same atomic replacement path before the first external post.
    if (batches.length) save(stateFile, seen);
    let rejected = false;
    for (const batch of batches) {
      if (signal?.aborted) break;
      try {
        if (notify) await notify(digest ? formatMessage(batch, true, total) : batch[0]);
        else if (!options.json) for (const item of batch) console.log(new Date().toISOString(), JSON.stringify(item));
      } catch (error) {
        if (error.status !== 400 || digest) throw Object.assign(error, { result });
        rejected = true;
        deferred.delete(batch[0].id);
        deferred.add(batch[0].id);
        health.deferred = [...deferred];
        log('Discord rejected listing (400); skipping it for this run.');
        continue;
      }
      for (const item of batch) {
        seen.add(item.id);
        deferred.delete(item.id);
      }
      save(stateFile, seen);
      result.delivered += batch.length;
    }
    if (!failures.length && !signal?.aborted) health.deferred = [...deferred];
    if (rejected) throw Object.assign(new Failure('delivery', 'Discord rejected a listing; inspect message formatting.'), { result });
    if (!signal?.aborted && !failures.length && config.overflow === 'discard' && matches.size > selected.length) {
      for (const id of matches.keys()) if (!deferred.has(id)) seen.add(id);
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

module.exports = { scan, loadHistory };

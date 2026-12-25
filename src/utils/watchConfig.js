const fs = require('node:fs');
const path = require('node:path');

const LIST_FIELDS = ['includeAll', 'includeAny', 'exclude', 'locations'];
const WATCH_FIELDS = ['name', 'query', 'region', ...LIST_FIELDS, 'minPrice', 'maxPrice', 'maxNew'];

function checkFields(value, allowed, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be an object.`);
  }
  for (const field of Object.keys(value)) {
    if (!allowed.includes(field)) throw new Error(`${label}: unknown field "${field}".`);
  }
}

function nonempty(value) {
  return typeof value === 'string' && value.trim() !== '';
}

function normalize(text) {
  return text.normalize('NFKC').toLowerCase()
    .replace(/(\d)\s+(gb|tb)\b/g, '$1$2')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function validateWatch(watch, index) {
  const label = `watches[${index}]`;
  checkFields(watch, WATCH_FIELDS, label);
  if (!nonempty(watch.query)) throw new Error(`${label}.query must be nonempty text.`);
  if (watch.name !== undefined && !nonempty(watch.name)) {
    throw new Error(`${label}.name must be nonempty text.`);
  }
  if (watch.region !== undefined && !/^[a-z0-9_-]+$/i.test(
    typeof watch.region === 'string' ? watch.region : ''
  )) {
    throw new Error(`${label}.region must be a Marketplace location slug or ID.`);
  }
  for (const field of LIST_FIELDS) {
    if (watch[field] === undefined) continue;
    if (!Array.isArray(watch[field]) || !watch[field].every(term => nonempty(term) && normalize(term))) {
      throw new Error(`${label}.${field} must be an array of nonempty phrases.`);
    }
  }
  for (const field of ['minPrice', 'maxPrice']) {
    if (watch[field] !== undefined && (!Number.isFinite(watch[field]) || watch[field] < 0)) {
      throw new Error(`${label}.${field} must be a nonnegative number.`);
    }
  }
  if (watch.minPrice > watch.maxPrice) throw new Error(`${label}.minPrice exceeds maxPrice.`);
  if (watch.maxNew !== undefined && (!Number.isSafeInteger(watch.maxNew) || watch.maxNew < 1)) {
    throw new Error(`${label}.maxNew must be a positive integer.`);
  }
  return { ...watch, query: watch.query.trim(), name: (watch.name ?? watch.query).trim() };
}

function loadConfig(root, configArg) {
  const configPath = configArg ? path.resolve(configArg) : path.join(root, 'watchers.json');
  let raw;
  try {
    raw = fs.readFileSync(configPath, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT' || configArg !== undefined) throw error;
  }
  const config = raw === undefined ? { watches: [{ query: 'macbook' }] } : JSON.parse(raw);
  checkFields(config, ['intervalMinutes', 'stateFile', 'watches'], 'Config');
  const intervalMs = (config.intervalMinutes ?? 10) * 60000;
  if (
    (config.intervalMinutes !== undefined && typeof config.intervalMinutes !== 'number') ||
    !Number.isFinite(intervalMs) || intervalMs < 60000 || intervalMs > 2147483647
  ) {
    throw new Error('intervalMinutes must be between 1 and 35791.');
  }
  if (!Array.isArray(config.watches) || !config.watches.length) {
    throw new Error('Config must contain at least one watch.');
  }
  if (config.stateFile !== undefined && !nonempty(config.stateFile)) {
    throw new Error('stateFile must be a nonempty path.');
  }

  const defaultState = path.join(root, '.marketplace', `${path.basename(configPath, '.json')}-seen.json`);
  const stateFile = config.stateFile === undefined
    ? defaultState
    : path.resolve(path.dirname(configPath), config.stateFile);
  if (stateFile === configPath) throw new Error('stateFile must be separate from the watcher config.');
  return { intervalMs, stateFile, watches: config.watches.map(validateWatch) };
}

function searchUrl(watch) {
  const market = watch.region ? `${watch.region}/` : '';
  const url = new URL(`https://www.facebook.com/marketplace/${market}search/`);
  url.searchParams.set('query', watch.query);
  url.searchParams.set('sortBy', 'creation_time_descend');
  return url.href;
}

function matchesWatch(item, watch) {
  const title = ` ${normalize(item.title)} `;
  const location = ` ${normalize(item.location)} `;
  const inTitle = term => title.includes(` ${normalize(term)} `);
  if (watch.includeAll?.length && !watch.includeAll.every(inTitle)) return false;
  if (watch.includeAny?.length && !watch.includeAny.some(inTitle)) return false;
  if (watch.exclude?.some(inTitle)) return false;
  if (watch.locations?.length && !watch.locations.some(term => location.includes(` ${normalize(term)} `))) {
    return false;
  }
  if (watch.minPrice === undefined && watch.maxPrice === undefined) return true;
  return item.amount !== null &&
    item.amount >= (watch.minPrice ?? 0) && item.amount <= (watch.maxPrice ?? Infinity);
}

module.exports = { loadConfig, searchUrl, matchesWatch };

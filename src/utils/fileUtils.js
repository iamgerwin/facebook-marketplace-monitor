const fs = require('node:fs');
const path = require('node:path');

function readSeen(filePath, required = false) {
  let raw;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch (error) {
    if (!required && error.code === 'ENOENT') return new Set();
    throw error;
  }
  const data = JSON.parse(raw);
  const entries = Array.isArray(data) ? data : data?.seen;
  if (!Array.isArray(entries)) throw new Error(`Invalid seen listings file: ${filePath}`);
  return new Set(entries.map(entry => {
    const value = entry && typeof entry === 'object' ? (entry.id ?? entry.link ?? entry.url) : entry;
    const id = typeof value === 'string' &&
      (value.match(/^\d+$/)?.[0] ?? value.match(/\/marketplace\/item\/(\d+)(?:[/?#]|$)/)?.[1]);
    if (!id) throw new Error(`Invalid listing ID in seen listings file: ${filePath}`);
    return id;
  }));
}

function writeSeen(filePath, seen) {
  writeJson(filePath, [...seen]);
}

function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempDir = fs.mkdtempSync(path.join(path.dirname(filePath), '.seen-'));
  const tempFile = path.join(tempDir, 'seen.json');
  try {
    fs.writeFileSync(tempFile, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
    fs.renameSync(tempFile, filePath);
  } finally {
    if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
    fs.rmdirSync(tempDir);
  }
}

module.exports = { readSeen, writeSeen, writeJson };

'use strict';

const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const ANALYTICS_ID_FILE = 'analytics-id';
const ANALYTICS_ID = /^mcp-anon-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// undefined when there is no file, null when its content is not an id; any other read error is thrown.
function readAnalyticsId(file) {
  try {
    const id = fs.readFileSync(file, 'utf8').trim();
    return ANALYTICS_ID.test(id) ? id : null;
  } catch (error) {
    if (error?.code === 'ENOENT') return undefined;
    throw error;
  }
}

// The random id usage analytics carry for this install, made on first use. It says nothing about the person or the
// computer. Call it only when an event is about to be sent: an account that opted out must leave no file. Returns
// `fallback` (a random id for this process) when the folder cannot be read or written.
function installAnalyticsId(dir, fallback) {
  const file = path.join(dir, ANALYTICS_ID_FILE);
  try {
    const saved = readAnalyticsId(file);
    if (saved) return saved;
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const staged = `${file}.tmp.${randomUUID()}`;
    try {
      fs.writeFileSync(staged, `mcp-anon-${randomUUID()}\n`, { mode: 0o600, flag: 'wx' });
      if (saved === null) {
        fs.renameSync(staged, file);
      } else {
        // link() fails when the file exists, so of two starts at once the first one wins and both read its id.
        try {
          fs.linkSync(staged, file);
        } catch (error) {
          if (error?.code !== 'EEXIST') throw error;
        }
      }
    } finally {
      fs.rmSync(staged, { force: true });
    }
    return readAnalyticsId(file) || fallback;
  } catch {
    return fallback;
  }
}

function removeAnalyticsId(dir) {
  try { fs.unlinkSync(path.join(dir, ANALYTICS_ID_FILE)); } catch { /* none saved, or not removable */ }
}

module.exports = { ANALYTICS_ID_FILE, installAnalyticsId, removeAnalyticsId };

'use strict';

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { createInterface } = require('node:readline');

const dayPattern = /^\d{4}-\d{2}-\d{2}$/;
const isCount = value => Number.isSafeInteger(value) && value >= 0;

function providerUsage(result) {
  const days = new Map();
  const hasDaily = Array.isArray(result?.dailyUsageBuckets);
  for (const item of hasDaily ? result.dailyUsageBuckets : []) {
    const day = item?.startDate;
    if (typeof day !== 'string' || !dayPattern.test(day) || !isCount(item.tokens)) continue;
    const date = new Date(day);
    if (Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day) days.set(day, item.tokens);
  }
  const lifetime = result?.summary?.lifetimeTokens;
  if (!hasDaily && !isCount(lifetime)) return null;
  return {
    source: 'account', lifetime: isCount(lifetime) ? lifetime : null,
    buckets: [...days].map(([day, tokens]) => ({ day, tokens })), observedAt: Date.now(),
    hasDaily
  };
}

async function collectRollouts(directory, earliest, result) {
  let entries;
  try { entries = await fsp.readdir(directory, { withFileTypes: true }); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  for (const entry of entries) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) await collectRollouts(file, earliest, result);
    if (!entry.isFile() || !/^rollout-.*\.jsonl$/i.test(entry.name)) continue;
    try {
      const stats = await fsp.stat(file);
      if (stats.mtimeMs >= earliest) result.push(file);
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}

async function localUsage(home, now = Date.now()) {
  const earliest = now - 31 * 86400000;
  const files = [];
  const daily = new Map();
  await collectRollouts(path.join(home, 'sessions'), earliest, files);
  await collectRollouts(path.join(home, 'archived_sessions'), earliest, files);
  let observed = false;
  const events = new Set();
  for (const file of files) {
    let last = 0;
    let threadId = '';
    const input = fs.createReadStream(file, { encoding: 'utf8' });
    const lines = createInterface({ input, crlfDelay: Infinity });
    try {
      for await (const line of lines) {
        if (!line.includes('"token_count"') && !line.includes('"session_meta"')) continue;
        let item;
        try { item = JSON.parse(line); } catch { continue; }
        if (item?.type === 'session_meta' && typeof item.payload?.id === 'string') {
          threadId = item.payload.id;
          continue;
        }
        if (item?.type !== 'event_msg' || item.payload?.type !== 'token_count') continue;
        const total = item.payload.info?.total_token_usage?.total_tokens;
        if (!isCount(total)) continue;
        const change = total >= last ? total - last : total;
        last = total;
        const timestamp = Date.parse(item.timestamp);
        if (!Number.isFinite(timestamp) || timestamp < earliest || timestamp > now) continue;
        observed = true;
        if (!change) continue;
        const signature = threadId + ':' + item.timestamp + ':' + total + ':' + change;
        if (events.has(signature)) continue;
        events.add(signature);
        const day = new Date(timestamp).toISOString().slice(0, 10);
        daily.set(day, (daily.get(day) ?? 0) + change);
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    } finally { lines.close(); input.destroy(); }
  }
  if (!observed) return null;
  return {
    source: 'local', lifetime: null, hasDaily: true, observedAt: Date.now(),
    buckets: [...daily].map(([day, tokens]) => ({ day, tokens }))
  };
}

module.exports = { providerUsage, localUsage };

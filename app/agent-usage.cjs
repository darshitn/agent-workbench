'use strict';

const fs = require('node:fs/promises');

const maxBytes = 64 * 1024;
const parseDate = value => typeof value === 'string' &&
  /^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/i.test(value) ? Date.parse(value) : NaN;

function agentUsageSnapshot(report, modifiedAt, now = Date.now()) {
  if (!Array.isArray(report?.windows) || report.windows.length > 32) throw new Error('Invalid usage report.');
  const fetchedAt = parseDate(report.fetched_at) || modifiedAt;
  const windows = [];
  for (const item of report.windows) {
    const label = typeof item?.label === 'string' ? item.label.trim() : '';
    const used = item?.used_percent;
    const reset = parseDate(item?.resets_at);
    if (!label || label.length > 80 || !Number.isFinite(used) || used < 0 || used > 100) continue;
    if (Number.isFinite(reset) && reset <= now) continue;
    windows.push({ label, used, resets: Number.isFinite(reset) ? reset / 1000 : null });
  }
  return {
    buckets: [{ key: 'external', windows: report.unavailable_reason ? [] : windows }],
    refreshedAt: fetchedAt
  };
}

async function readAgentUsage(file) {
  const handle = await fs.open(file, 'r');
  try {
    const stats = await handle.stat();
    if (!stats.isFile()) throw new Error('Select a regular JSON file.');
    if (stats.size > maxBytes) throw new Error('The usage file is too large.');
    const buffer = Buffer.alloc(stats.size);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    const json = buffer.subarray(0, offset).toString('utf8').replace(/^\uFEFF/, '');
    return agentUsageSnapshot(JSON.parse(json), stats.mtimeMs);
  } finally { await handle.close(); }
}

async function readHermesUsage(execute, resolveCli, cwd, env, signal) {
  const launch = resolveCli({ command: 'hermes', args: ['usage', '--json'] }, env);
  const { stdout } = await execute(launch.command, launch.args, {
    cwd, env: { ...env, ...launch.extraEnv }, maxBuffer: maxBytes,
    timeout: 8000, windowsHide: true, signal
  });
  return agentUsageSnapshot(JSON.parse(stdout.replace(/^\uFEFF/, '')), Date.now());
}

module.exports = { agentUsageSnapshot, readAgentUsage, readHermesUsage };

'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { providerUsage, localUsage } = require('../app/usage.cjs');
const { combineTokenUsage } = require('../app/usage-summary.js');

test('combined usage sums reported days and tracks lifetime coverage separately', () => {
  const combined = combineTokenUsage([
    { hasDaily: true, source: 'account', lifetime: 80, buckets: [{ day: '2026-11-21', tokens: 40 }] },
    { hasDaily: true, source: 'local', lifetime: null, buckets: [{ day: '2026-11-21', tokens: 20 }] },
    { hasDaily: false, source: 'account', lifetime: 0, buckets: [] },
    null
  ]);
  assert.deepEqual(combined, {
    source: 'mixed', hasDaily: true, dailyProfiles: 2, lifetimeProfiles: 2,
    lifetime: 80, buckets: [{ day: '2026-11-21', tokens: 60 }]
  });
  assert.equal(combineTokenUsage([null, undefined]), null);
});

test('account snapshots distinguish missing daily data from reported zeros', () => {
  assert.equal(providerUsage({ summary: { lifetimeTokens: 0 } }).hasDaily, false);
  const data = providerUsage({
    summary: { lifetimeTokens: null },
    dailyUsageBuckets: [
      { startDate: '2026-11-21', tokens: 0 }, { startDate: 'invalid', tokens: 200 },
      { startDate: '2026-02-30', tokens: 100 }
    ]
  });
  assert.equal(data.source, 'account');
  assert.equal(data.lifetime, null);
  assert.deepEqual(data.buckets, [{ day: '2026-11-21', tokens: 0 }]);
  assert.equal(providerUsage({}), null);
  assert.equal(providerUsage({ summary: { lifetimeTokens: 42 }, dailyUsageBuckets: {} }).lifetime, 42);
});

test('local totals count incremental usage across duplicate and archived rollout records', async t => {
  const parent = fs.realpathSync(os.tmpdir());
  const root = fs.mkdtempSync(path.join(parent, 'workbench-usage-'));
  t.after(() => {
    const actual = fs.realpathSync(root);
    assert.equal(path.dirname(actual), parent);
    assert.ok(path.basename(actual).startsWith('workbench-usage-'));
    fs.rmSync(actual, { recursive: true, force: true });
  });
  assert.equal(await localUsage(root), null);
  const sessions = path.join(root, 'sessions');
  const archive = path.join(root, 'archived_sessions');
  fs.mkdirSync(sessions);
  fs.mkdirSync(archive);
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const first = new Date(now - 10).toISOString();
  const second = now.toISOString();
  function usage(timestamp, count) {
    return JSON.stringify({
      timestamp, type: 'event_msg', payload: {
        type: 'token_count', info: { total_token_usage: { total_tokens: count } }
      }
    });
  }
  const rows = [usage(first, 50), usage(first, 50), 'damaged line', usage(second, 92)].join('\n');
  const header = id => JSON.stringify({ type: 'session_meta', payload: { id } }) + '\n';
  fs.writeFileSync(path.join(sessions, 'rollout-test.jsonl'), header('first') + rows);
  fs.writeFileSync(path.join(archive, 'rollout-copy.jsonl'), header('first') + rows);
  fs.writeFileSync(path.join(sessions, 'rollout-other.jsonl'), header('second') + usage(first, 50));
  const data = await localUsage(root, now.getTime());
  assert.equal(data.source, 'local');
  assert.equal(data.lifetime, null);
  assert.equal(data.buckets.map(bucket => bucket.tokens).reduce((sum, count) => sum + count, 0), 142);
  assert.ok(data.buckets.some(bucket => bucket.day === today));
});

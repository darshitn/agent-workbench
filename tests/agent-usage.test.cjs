'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { agentUsageSnapshot, readAgentUsage, readHermesUsage } = require('../app/agent-usage.cjs');
const { hasNativeAgentUsage } = require('../app/agent-catalog.js');
const { storeAt } = require('../app/storage.cjs');

test('Hermes uses the documented quota query with bounded output in a separate process', async () => {
  assert.equal(hasNativeAgentUsage({ provider: 'hermes' }), true);
  assert.equal(hasNativeAgentUsage({ provider: 'hermes', command: 'hermes', args: ['--profile', 'work'] }), false);
  assert.equal(hasNativeAgentUsage({ provider: 'custom', command: 'hermes' }), false);
  const env = { HERMES_HOME: 'profile-data' };
  const execute = async (file, args, options) => {
    assert.equal(file, 'hermes.exe');
    assert.deepEqual(args, ['usage', '--json']);
    assert.deepEqual(options.env, env);
    assert.equal(options.cwd, 'app-data');
    assert.ok(options.windowsHide && options.timeout > 0 && options.maxBuffer > 0);
    return { stdout: JSON.stringify({ windows: [{ label: 'Weekly', used_percent: 25 }] }) };
  };
  const resolveCli = ({ command, args }) => ({ command: command + '.exe', args });
  const result = await readHermesUsage(execute, resolveCli, 'app-data', env);
  assert.equal(result.buckets[0].windows[0].used, 25);
});

test('external reports preserve real zero usage, omit expired or absent limits, and parse reset time zones', () => {
  const result = agentUsageSnapshot({ fetched_at: '2026-11-22T12:00:00Z', windows: [
    { label: 'Weekly', used_percent: 37.5, resets_at: '2026-11-29T17:30:00+05:30' },
    { label: 'Unused', used_percent: 0 },
    { label: 'Expired', used_percent: 87, resets_at: '2026-11-22T12:00:00Z' },
    { label: 'No quota', used_percent: null },
    { label: 'Invalid', used_percent: 101 }
  ] }, 0, Date.parse('2026-11-22T12:00:00Z'));
  assert.equal(result.refreshedAt, Date.parse('2026-11-22T12:00:00Z'));
  assert.deepEqual(result.buckets[0].windows, [
    { label: 'Weekly', used: 37.5, resets: Date.parse('2026-11-29T12:00:00Z') / 1000 },
    { label: 'Unused', used: 0, resets: null }
  ]);
});

test('linked reports are stored per external profile and read without modifying the source', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-agent-usage-'));
  const file = path.join(root, 'usage.json');
  t.after(async () => {
    await fs.rm(file, { force: true });
    await fs.rm(path.join(root, 'workspace.json'), { force: true });
    await fs.rmdir(root);
  });
  const store = storeAt(root);
  const initial = store.snapshot().accounts[0];
  const agent = store.addAccount({ provider: 'custom', name: 'Test', command: 'example' });
  assert.throws(() => store.setAgentUsageFile(initial.id, file), /Codex/);
  assert.throws(() => store.setAgentUsageFile(agent.id, 'relative.json'), /local JSON/);
  store.setAgentUsageFile(agent.id, file);
  assert.equal(storeAt(root).account(agent.id).usageFile, file);
  const json = '\uFEFF' + JSON.stringify({ windows: [{ label: 'Monthly', used_percent: 40 }] });
  await fs.writeFile(file, json);
  assert.equal((await readAgentUsage(file)).buckets[0].windows[0].used, 40);
  store.setAgentUsageFile(agent.id, null);
  assert.equal(storeAt(root).account(agent.id).usageFile, undefined);
  assert.equal(await fs.readFile(file, 'utf8'), json);
  await fs.writeFile(file, '{');
  await assert.rejects(readAgentUsage(file), SyntaxError);
  await fs.writeFile(file, ' '.repeat(65537));
  await assert.rejects(readAgentUsage(file), /too large/);
});

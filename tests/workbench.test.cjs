'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { storeAt } = require('../app/storage.cjs');
const { customCli } = require('../app/custom-cli.cjs');
const { sharedSkills, useProfileSkills } = require('../app/skills.cjs');
const { readSessions, removeRemainingRollouts, saveHandoff, profileEnv, usageWindows, openRpc } = require('../app/codex.cjs');

function temp(t) {
  const parent = fs.realpathSync.native(os.tmpdir());
  const root = fs.mkdtempSync(path.join(parent, 'workbench-test-'));
  t.after(() => {
    const actual = fs.realpathSync.native(root);
    assert.equal(path.dirname(actual), parent);
    assert.ok(path.basename(actual).startsWith('workbench-test-'));
    fs.rmSync(actual, { recursive: true, force: true, maxRetries: 10 });
  });
  return root;
}

test('custom CLI resolves an installed executable without running a shell command string', t => {
  const root = temp(t);
  const executable = path.join(root, process.platform === 'darwin' ? 'test-agent' : 'test-agent.exe');
  fs.writeFileSync(executable, '', { mode: 0o755 });
  const env = { PATH: root };
  const args = ['folder with spaces', 'literal & character'];
  assert.deepEqual(customCli({ command: 'test-agent', args }, env), {
    label: 'test-agent', command: executable, args, extraEnv: {}
  });
  if (process.platform === 'win32') assert.equal(customCli({ command: 'test-agent', args }, { Path: root }).command, executable);
  assert.throws(() => customCli({ command: 'test-agent --flag', args: [] }, env), /Put arguments below/);
  assert.throws(() => customCli({ command: '..\\test-agent', args: [] }, env), /full path/);
  assert.throws(() => customCli({ command: 'missing', args: [] }, env), /Executable not found/);
});

test('Windows command wrappers return the native process exit code', { skip: process.platform !== 'win32' }, t => {
  const root = temp(t);
  const command = path.join(root, 'status.cmd');
  fs.writeFileSync(command, '@exit /b 7\r\n');
  const cli = customCli({ command, args: [] });
  const result = require('node:child_process').spawnSync(cli.command, cli.args, {
    env: { ...process.env, ...cli.extraEnv }, windowsHide: true
  });
  assert.ifError(result.error);
  assert.equal(result.status, 7);
});

test('skill removal targets only listed skill folders in the shared library', async t => {
  const root = temp(t);
  const directory = path.join(root, 'skills');
  const skill = path.join(directory, 'Review_Tool');
  const outside = path.join(root, 'outside');
  fs.mkdirSync(skill, { recursive: true });
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(skill, 'SKILL.md'), 'Review');
  fs.writeFileSync(path.join(outside, 'SKILL.md'), 'Keep');
  fs.symlinkSync(outside, path.join(directory, 'linked'), 'junction');
  const store = sharedSkills(directory);
  const targets = [];
  const trash = target => targets.push(target);
  await assert.rejects(store.remove('../outside', trash), /shared skills library/);
  await assert.rejects(store.remove('linked', trash), /shared skills library/);
  await store.remove('Review_Tool', trash);
  assert.deepEqual(targets, [fs.realpathSync(skill)]);
});

test('legacy projects import once and preferences persist independently', t => {
  const root = temp(t);
  const fixture = fs.mkdtempSync(path.join(root, 'project '));
  fs.writeFileSync(path.join(root, 'recent-projects.txt'), fixture + '\n');
  const store = storeAt(root);
  const id = store.snapshot().selectedProject;
  assert.equal(store.addProject(process.platform === 'win32' ? fixture.toUpperCase() : fixture).id, id);
  assert.equal(store.snapshot().projects.length, 1);
  const first = store.snapshot().accounts[0];
  const second = store.addAccount('  Research  ');
  store.setSettings({ defaultAccount: second.id, appearance: 'solid', usage: 'remaining', fontSize: 19 });
  store.setPosition(id, second.id, null, true);
  store.setPosition(id, first.id, null, false);
  assert.equal(store.snapshot().accountPositions[id][second.id].pendingHandoff, true);
  store.setPosition(id, second.id, null, true);
  const next = storeAt(root);
  assert.equal(next.snapshot().settings.fontSize, 19);
  assert.equal(next.snapshot().settings.usage, 'remaining');
  assert.equal(next.snapshot().positions[id].pendingHandoff, true);
  assert.notEqual(next.accountHome(first.id), next.accountHome(second.id));
  assert.match(fs.readFileSync(path.join(next.accountHome(first.id), 'config.toml'), 'utf8'), /"file"/);
  next.removeAccount(second.id);
  assert.equal(next.snapshot().positions[id], undefined);
  assert.equal(next.snapshot().settings.defaultAccount, undefined);
  assert.equal(fs.existsSync(fixture), true);
});

test('custom skills folder persists and resets to the original location', t => {
  const root = temp(t);
  const folder = path.join(root, 'Shared Skills');
  assert.equal(storeAt(root).skillsFolder(), null);
  storeAt(root).setSkillsFolder(folder);
  assert.equal(storeAt(root).skillsFolder(), folder);
  storeAt(root).setSkillsFolder(null);
  assert.equal(storeAt(root).skillsFolder(), null);
});

test('Codex profile skill paths share installs and restore existing local skills on reset', async t => {
  const root = temp(t);
  const store = storeAt(root);
  const first = store.accountHome(store.snapshot().accounts[0].id);
  const second = store.accountHome(store.addAccount('Second').id);
  const local = path.join(first, 'skills', 'local-skill');
  fs.mkdirSync(local, { recursive: true });
  fs.writeFileSync(path.join(local, 'SKILL.md'), 'Keep this profile skill');
  const library = path.join(root, 'Shared Skills');
  const alternate = path.join(root, 'Alternate Library');
  fs.mkdirSync(library);
  fs.mkdirSync(alternate);

  useProfileSkills(first, library);
  useProfileSkills(second, library);
  const installed = path.join(first, 'skills', 'installed-skill');
  fs.mkdirSync(installed);
  fs.writeFileSync(path.join(installed, 'SKILL.md'), 'Installed by Codex');
  assert.deepEqual(await sharedSkills(library).list(), [{ name: 'installed-skill', removable: true }]);
  assert.equal(fs.readFileSync(path.join(second, 'skills', 'installed-skill', 'SKILL.md'), 'utf8'), 'Installed by Codex');

  useProfileSkills(first, alternate);
  assert.deepEqual(fs.readdirSync(path.join(first, 'skills')), []);
  assert.deepEqual(fs.readdirSync(library), ['installed-skill']);
  fs.rmdirSync(alternate);
  useProfileSkills(first, null);
  useProfileSkills(second, null);
  assert.equal(fs.readFileSync(path.join(local, 'SKILL.md'), 'utf8'), 'Keep this profile skill');
  assert.equal(fs.existsSync(path.join(second, 'skills')), false);
  assert.deepEqual(fs.readdirSync(library), ['installed-skill']);
});

test('saved chats exclude spawned agents even when their titles match real chats', async t => {
  const home = temp(t);
  const folder = path.join(home, 'project');
  const parent = randomUUID();
  const fork = randomUUID();
  const child = randomUUID();
  const legacy = randomUUID();
  for (const archived of [false, true]) {
    const directory = path.join(home, archived ? 'archived_sessions' : 'sessions');
    fs.mkdirSync(directory);
    for (const metadata of [
      { id: parent, thread_source: 'user' },
      { id: fork, forked_from_id: parent },
      { id: child, thread_source: 'subagent' },
      { id: legacy, source: { subagent: { thread_spawn: { parent_thread_id: parent } } } }
    ]) {
      fs.writeFileSync(path.join(directory, 'rollout-' + metadata.id + '.jsonl'), [
        { type: 'session_meta', payload: { cwd: folder, ...metadata } },
        { type: 'event_msg', payload: { type: 'user_message', message: 'Same opening' } }
      ].map(JSON.stringify).join('\n'));
    }
    const sessions = await readSessions(home, folder, archived);
    assert.deepEqual(sessions.map(entry => entry.id).sort(), [parent, fork].sort());
    assert.deepEqual(await readSessions(home, folder, archived, { threadId: child }), []);
  }
});

test('complete history and direct chat lookup include older conversations', async t => {
  const home = temp(t);
  const folder = path.join(home, 'project');
  const location = path.join(home, 'sessions');
  fs.mkdirSync(location);
  const ids = Array.from({ length: 40 }, () => randomUUID());
  for (const [index, id] of ids.entries()) {
    const rows = [
      { type: 'session_meta', payload: { cwd: folder, id } },
      { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ text: 'Chat ' + index }] } }
    ];
    fs.writeFileSync(path.join(location, 'rollout-' + String(index).padStart(2, '0') + '-' + id + '.jsonl'),
      rows.map(JSON.stringify).join('\n'));
  }
  assert.equal((await readSessions(home, folder)).length, 35);
  assert.equal((await readSessions(home, folder, false, { limit: Infinity })).length, ids.length);
  assert.equal((await readSessions(home, folder, false, { threadId: ids[0] }))[0].id, ids[0]);
  assert.deepEqual(await readSessions(home, path.join(home, 'other'), false, { threadId: ids[0] }), []);
});

test('local deletion removes matching active and archived copies while keeping other workspaces and profiles', async t => {
  const root = temp(t);
  const home = path.join(root, 'account');
  const other = path.join(root, 'other-account');
  const workspace = path.join(root, 'workspace');
  const separate = path.join(root, 'separate-workspace');
  const id = randomUUID();

  function write(directory, folder, prefix) {
    fs.mkdirSync(directory, { recursive: true });
    const file = path.join(directory, 'rollout-' + prefix + '-' + id + '.jsonl');
    fs.writeFileSync(file, [
      { type: 'session_meta', payload: { cwd: folder, id } },
      { type: 'response_item', payload: { role: 'user', type: 'message', content: [{ text: 'Fixture' }] } }
    ].map(JSON.stringify).join('\n'));
    return file;
  }

  const active = write(path.join(home, 'sessions'), workspace, 'active');
  const duplicate = write(path.join(home, 'sessions'), workspace, 'copy');
  const archived = write(path.join(home, 'archived_sessions'), workspace, 'archive');
  const differentWorkspace = write(path.join(home, 'sessions'), separate, 'different-workspace');
  const differentProfile = write(path.join(other, 'sessions'), workspace, 'different-profile');
  await removeRemainingRollouts(home, workspace, id);
  for (const file of [active, duplicate, archived]) assert.equal(fs.existsSync(file), false);
  for (const file of [differentWorkspace, differentProfile]) assert.equal(fs.existsSync(file), true);
});

test('Codex children get isolated storage without inherited provider credentials', () => {
  const env = profileEnv('new-profile', {
    CodeX_Home: 'old', CODEX_TOKEN: 'old', OPENAI_API_KEY: 'old', CHATGPT_TOKEN: 'old', PATH: 'good'
  });
  const { PATH, ...profile } = env;
  assert.deepEqual(profile, { CODEX_HOME: 'new-profile', CODEX_SQLITE_HOME: 'new-profile' });
  assert.equal(PATH.split(path.delimiter)[0], 'good');
  if (process.platform === 'darwin') assert.ok(PATH.split(':').includes('/opt/homebrew/bin'));
});

test('Codex RPC ignores stray output and continues handling valid responses', async t => {
  const root = temp(t);
  fs.writeFileSync(path.join(root, 'app-server'), `
    const input = require('node:readline').createInterface({ input: process.stdin });
    input.on('line', line => {
      const request = JSON.parse(line);
      if (request.id === undefined) return;
      console.log('null');
      console.log('not JSON');
      console.log(JSON.stringify({ id: request.id, result: { accepted: true } }));
    });
  `);
  const rpc = openRpc(process.execPath, root);
  try {
    await rpc.initialize();
    assert.deepEqual(await rpc.request('account/read'), { accepted: true });
  } finally {
    rpc.close();
  }
});

test('usage merges supported windows without substituting zeros for a missing window', () => {
  const short = { windowDurationMins: 300, usedPercent: 0, resetsAt: 100 };
  const weekly = { windowDurationMins: 10080, usedPercent: 41, resetsAt: 400 };
  const output = usageWindows({
    rateLimits: { limitId: 'codex', primary: weekly },
    rateLimitsByLimitId: {
      codex: { primary: short, secondary: null },
      mini: { limitName: 'Mini', primary: short, secondary: null }
    }
  });
  assert.deepEqual(output[0].windows, [
    { minutes: 300, used: 0, resets: 100 },
    { minutes: 10080, used: 41, resets: 400 }
  ]);
  assert.equal(output[1].windows.length, 1);
  assert.deepEqual(usageWindows({}), []);
});

test('history stays scoped to its project and handoff holds the user and agent messages', async t => {
  const root = temp(t);
  const folder = path.join(root, 'choose me');
  fs.mkdirSync(folder);
  const sessions = path.join(root, 'sessions', '2026', '11', '21');
  fs.mkdirSync(sessions, { recursive: true });
  const id = randomUUID();
  const transcript = [
    { type: 'session_meta', payload: { id, cwd: folder, instructions: 'a'.repeat(30000) } },
    { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Repair the export' }] } },
    { type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Export now preserves filenames.' }] } },
    { type: 'world_state', payload: { oversized: 'a'.repeat(1100000) } }
  ];
  fs.writeFileSync(path.join(sessions, 'rollout-sample.jsonl'), transcript.map(JSON.stringify).join('\n') + '\n');
  const found = await readSessions(root, folder);
  assert.equal(found[0].id, id);
  assert.equal(found[0].title, 'Repair the export');
  assert.deepEqual(await readSessions(root, path.join(root, 'somewhere else')), []);
  const file = await saveHandoff({ id: randomUUID(), folder }, { name: 'Account 1' }, { id: randomUUID() }, found[0]);
  const data = fs.readFileSync(file, 'utf8');
  assert.match(data, /Repair the export/);
  assert.match(data, /Export now preserves filenames/);
  assert.match(data, new RegExp(id));
  assert.equal(path.dirname(file), path.join(folder, '.agent-workbench', 'handoffs'));
});

test('legacy handoffs migrate into the project without overwriting local copies', async t => {
  const { restoreHandoff } = require('../app/handoff.cjs');
  const { execFileSync } = require('node:child_process');
  const root = temp(t);
  const project = { id: randomUUID(), folder: path.join(root, 'project') };
  const account = randomUUID();
  fs.mkdirSync(project.folder);
  execFileSync('git', ['init', '-q', project.folder], { windowsHide: true });
  assert.equal(await restoreHandoff(root, project, account), null);
  assert.equal(fs.existsSync(path.join(project.folder, '.agent-workbench')), false);
  const legacyDir = path.join(root, 'handoffs');
  fs.mkdirSync(legacyDir);
  const original = path.join(legacyDir, project.id + '-' + account + '.md');
  fs.writeFileSync(original, 'Original handoff');
  const migrated = await restoreHandoff(root, project, account);
  assert.equal(migrated, path.join(project.folder, '.agent-workbench', 'handoffs', account + '.md'));
  assert.equal(fs.readFileSync(migrated, 'utf8'), 'Original handoff');
  execFileSync('git', ['-C', project.folder, 'check-ignore', '-q', '--', path.relative(project.folder, migrated)], { windowsHide: true });
  fs.writeFileSync(migrated, 'Local edit');
  assert.equal(await restoreHandoff(root, project, account), migrated);
  assert.equal(fs.readFileSync(migrated, 'utf8'), 'Local edit');
  assert.equal(fs.readFileSync(original, 'utf8'), 'Original handoff');
});

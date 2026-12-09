'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const execute = promisify(execFile);
const { app, BrowserWindow, ipcMain, Menu, dialog, shell, clipboard, session } = require('electron');
const { storeAt, uuid } = require('./storage.cjs');
const { sharedSkills, useProfileSkills } = require('./skills.cjs');
const { customCli } = require('./custom-cli.cjs');
const { readAgentUsage, readHermesUsage } = require('./agent-usage.cjs');
const { agentCatalog, isCodexAccount, hasNativeAgentUsage, hasAgentUsage } = require('./agent-catalog.js');
const { workbenchUpdater } = require('./app-update.cjs');
const { providerUsage, localUsage } = require('./usage.cjs');
const { restoreHandoff, writeProjectHandoff } = require('./handoff.cjs');
const { locateCodex, managedCodex, sandboxArgs, profileEnv, openRpc, usageWindows, readSessions, removeRemainingRollouts, saveHandoff, sessionPreview, handoffDraft } = require('./codex.cjs');

const isMac = process.platform === 'darwin';
const authHosts = new Set(['auth.openai.com', 'auth0.openai.com', 'chatgpt.com', 'platform.openai.com']);

function verifyLoginUrl(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || !authHosts.has(url.hostname) ||
      url.username || url.password || url.port) throw new Error('Codex returned an unrecognized browser sign-in address.');
  return url.href;
}

function boot(options = {}) {
  const root = options.root || path.join((isMac ? null : process.env.LOCALAPPDATA) || app.getPath('appData'), 'AgentWorkbench');
  const defaultSkillsFolder = options.skillRoot || path.join(os.homedir(), '.agents', 'skills');
  fs.mkdirSync(root, { recursive: true });
  app.setPath('userData', path.join(root, 'desktop'));
  if (!app.requestSingleInstanceLock()) { app.quit(); return; }

  let win;
  let updateTimer;
  let firstUpdateCheck;
  let store;
  const terminals = new Map();
  const deletingChats = new Set();
  const removingAccounts = new Set();
  let opening = false;
  let shuttingDown = false;
  let login;
  const requests = new Set();
  const cached = new Map();
  const usageTasks = new Map();
  const foregroundSupport = new Map();
  const projectRoot = path.join(__dirname, '..');
  let updatingRuntime;
  const refreshing = new Map();
  const agentUsageAbort = new AbortController();
  const cli = () => options.cli || locateCodex();
  const launchPty = options.pty || ((...args) => require('node-pty').spawn(...args));

  function skillsFolder() {
    return store.skillsFolder() || defaultSkillsFolder;
  }

  function skillsFolderAvailable(folder) {
    try { return fs.statSync(folder).isDirectory(); }
    catch { return false; }
  }

  function requireSkillsFolder(folder) {
    if (!skillsFolderAvailable(folder)) {
      throw new Error('The selected skills folder is unavailable. Reconnect its drive or choose a folder in Settings → Skills.');
    }
  }

  async function skillLibrary() {
    const custom = Boolean(store.skillsFolder());
    const folder = skillsFolder();
    const available = !custom || skillsFolderAvailable(folder);
    return { folder, custom, available, entries: available ? await sharedSkills(folder).list() : [] };
  }

  function appCli() {
    const command = cli();
    if (!command) throw new Error('Codex CLI was not found. Install it or set AGENT_WORKBENCH_CODEX to its executable.');
    return command;
  }

  function emit(event, value) {
    if (win && !win.isDestroyed()) win.webContents.send(event, value);
  }

  const updates = workbenchUpdater(options.updater || (
    app.isPackaged && ['win32', 'darwin'].includes(process.platform) && fs.existsSync(path.join(process.resourcesPath, 'app-update.yml'))
      ? require('electron-updater').autoUpdater : null
  ), app.getVersion(), state => emit('app-update', state), async () => {
    if (!terminals.size) return true;
    const result = await (options.confirmUpdate || dialog.showMessageBox)(win, {
      type: 'question', title: 'Restart Agent Workbench?',
      message: 'Installing the update will close the running terminals.',
      detail: 'Finish any active Codex turn or PowerShell command before restarting.',
      buttons: ['Restart and install', 'Later'], defaultId: 1, cancelId: 1
    });
    return result.response === 0;
  });

  function stop(id) {
    const previous = terminals.get(id);
    if (!previous) return;
    terminals.delete(id);
    for (const subscription of previous.subscriptions) subscription.dispose();
    try { previous.terminal.kill(); } catch { /* PTY already exited */ }
  }

  function stopAndWait(view) {
    view.closing ??= waitForTerminalExit(view).finally(() => { delete view.closing; });
    return view.closing;
  }

  async function waitForTerminalExit(view) {
    let subscription;
    let timeout;
    let pidCheck;
    try {
      const exited = new Promise((resolve, reject) => {
        subscription = view.terminal.onExit(resolve);
        if (Number.isInteger(view.terminal.pid) && view.terminal.pid > 0) {
          pidCheck = setInterval(() => {
            try { process.kill(view.terminal.pid, 0); }
            catch (error) { if (error.code === 'ESRCH') resolve(); }
          }, 200);
        }
        timeout = setTimeout(() => reject(new Error('The terminal did not report that it stopped. Try again after it exits.')), 8000);
      });
      // Retain the terminal in the workspace until the PTY actually reports exit.
      view.terminal.kill();
      await exited;
      if (terminals.get(view.id) === view) {
        terminals.delete(view.id);
        for (const listener of view.subscriptions) listener.dispose();
      }
      emit('terminal-closed', { id: view.id });
    } finally {
      clearTimeout(timeout);
      clearInterval(pidCheck);
      subscription?.dispose();
    }
  }

  function terminalFor(projectId) {
    return [...terminals.values()].reverse().find(entry => entry.projectId === projectId && entry.accountId && entry.kind !== 'agent');
  }

  function rpcFor(accountId, event) {
    const rpc = (options.rpc || openRpc)(appCli(), store.accountHome(accountId), event);
    requests.add(rpc);
    return rpc;
  }

  function closeRpc(rpc) {
    requests.delete(rpc);
    rpc.close();
  }

  function updateStatus(id, status) {
    if (!store.snapshot().accounts.some(entry => entry.id === id)) return;
    cached.set(id, status);
    emit('account-status', { id, ...status });
  }

  function refreshAccount(id) {
    const account = store.account(id);
    if (removingAccounts.has(id)) return Promise.resolve(null);
    if (refreshing.has(id)) return refreshing.get(id);
    if (!isCodexAccount(account)) {
      if (!hasAgentUsage(account)) return Promise.resolve(null);
      const work = account.usageFile ? readAgentUsage(account.usageFile)
        : readHermesUsage(execute, customCli, root, profileEnv(), agentUsageAbort.signal);
      const operation = work.catch(() => ({ buckets: [], usageError: account.usageFile
        ? 'Could not read the linked usage file.' : 'Hermes quota unavailable. Check your sign-in and CLI version.' }))
        .then(status => {
          if (store.account(id).usageFile === account.usageFile) updateStatus(id, status);
        }).finally(() => refreshing.delete(id));
      refreshing.set(id, operation);
      return operation;
    }
    if (login?.id === id) return cached.get(id) ?? null;
    const operation = (async () => {
      let rpc;
      try {
        rpc = rpcFor(id);
        await rpc.initialize();
        const output = await rpc.request('account/read', { refreshToken: false });
        const account = output?.account;
        if (!account) {
          updateStatus(id, { state: 'signed-out', buckets: [] });
          return;
        }
        const status = { state: 'signed-in', email: account.email || '', plan: account.planType || '', buckets: [] };
        if (String(account.type).toLowerCase().startsWith('chatgpt')) {
          try {
            status.buckets = usageWindows(await rpc.request('account/rateLimits/read'));
            status.refreshedAt = Date.now();
          } catch {
            status.buckets = cached.get(id)?.buckets || [];
            status.refreshedAt = cached.get(id)?.refreshedAt;
            status.usageError = 'Could not refresh limits.';
          }
        }
        updateStatus(id, status);
      } catch {
        const previous = cached.get(id);
        updateStatus(id, previous ? { ...previous, usageError: 'Could not contact Codex.' }
          : { state: 'unavailable', buckets: [] });
      } finally {
        if (rpc) closeRpc(rpc);
      }
    })().finally(() => refreshing.delete(id));
    refreshing.set(id, operation);
    return operation;
  }

  function finishLogin(current, error, success = false) {
    if (login !== current) return;
    clearTimeout(current.timer);
    login = null;
    if (current.rpc) closeRpc(current.rpc);
    emit('account-login', { id: current.id, error: error || null, success });
    if (!shuttingDown) void refreshAccount(current.id);
  }

  async function beginLogin(id) {
    if (!isCodexAccount(store.account(id))) throw new Error('Sign in through this agent’s terminal.');
    if (removingAccounts.has(id)) throw new Error('This account is being removed.');
    store.account(id);
    if (login) {
      if (login.id === id && login.url) return { url: login.url };
      throw new Error('Finish or cancel the current browser sign-in first.');
    }
    const current = { id };
    login = current;
    try {
      if (refreshing.has(id)) await refreshing.get(id);
      if (login !== current) throw new Error('Sign-in canceled.');
      current.rpc = rpcFor(id, (method, params) => {
        if (method !== 'account/login/completed' || current.canceling || !current.loginId || current.loginId !== params?.loginId) return;
        finishLogin(current, params.success ? null : 'Codex sign-in did not complete. Start again to get a new link.', params.success === true);
      });
      await current.rpc.initialize();
      const response = await current.rpc.request('account/login/start', { type: 'chatgpt' });
      if (login !== current) throw new Error('Sign-in canceled.');
      current.loginId = response.loginId;
      current.url = verifyLoginUrl(response.authUrl);
      current.timer = setTimeout(() => finishLogin(current, 'The sign-in link expired. Start again to get a new link.'), 10 * 60 * 1000);
      return { url: current.url };
    } catch (error) {
      finishLogin(current, null);
      throw error;
    }
  }

  async function cancelLogin(id) {
    const current = login;
    if (!current || current.id !== id) return;
    current.canceling = true;
    try {
      if (current.loginId) await current.rpc.request('account/login/cancel', { loginId: current.loginId });
    } finally { finishLogin(current, null); }
  }

  async function removeAccount(id) {
    const account = store.account(id);
    if (opening || deletingChats.size || removingAccounts.has(id)) {
      throw new Error('The workspace is busy. Try again once it is ready.');
    }
    removingAccounts.add(id);
    try {
      if (login?.id === id) await cancelLogin(id);
      if (refreshing.has(id)) await refreshing.get(id);
      if (usageTasks.has(id)) await usageTasks.get(id).catch(() => {});
      for (const view of [...terminals.values()]) {
        if (view.accountId === id && terminals.get(view.id) === view) await stopAndWait(view);
      }
      if (isCodexAccount(account)) {
        // Removing the file-backed credentials leaves the saved conversation files intact.
        fs.rmSync(path.join(store.accountHome(id), 'auth.json'), { force: true });
      }
      store.removeAccount(id);
      cached.delete(id);
      return snapshot();
    } finally { removingAccounts.delete(id); }
  }

  function snapshot() {
    const managed = managedCodex(projectRoot);
    const executable = cli();
    return { ...store.snapshot(), statuses: Object.fromEntries(cached), cli: Boolean(executable), platform: process.platform, externalRuntime: isMac || app.isPackaged,
      cliVersion: managed?.exe === executable ? managed?.version : null };
  }

  function tokenUsage(id) {
    if (!isCodexAccount(store.account(id))) return null;
    if (removingAccounts.has(id)) return null;
    const home = store.accountHome(id);
    if (usageTasks.has(id)) return usageTasks.get(id);
    const work = (async () => {
      let rpc;
      try {
        if (login?.id !== id) {
          rpc = rpcFor(id);
          await rpc.initialize();
          const account = await rpc.request('account/read', { refreshToken: false });
          if (account?.account) {
            const usage = providerUsage(await rpc.request('account/usage/read'));
            if (usage) return usage;
          }
        }
      } catch { /* The local view remains available if the provider does not report token usage. */ }
      finally { if (rpc) closeRpc(rpc); }
      return localUsage(home);
    })().finally(() => usageTasks.delete(id));
    usageTasks.set(id, work);
    return work;
  }

  async function updateRuntime() {
    if (isMac || app.isPackaged) throw new Error('Update the Codex CLI using its official installer.');
    if (process.env.AGENT_WORKBENCH_CODEX) throw new Error('An explicit Codex executable override is active.');
    if (!updatingRuntime) {
      const script = path.join(projectRoot, 'scripts', 'Update-Codex.ps1');
      updatingRuntime = execute('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script],
        { cwd: projectRoot, windowsHide: true, timeout: 180000 }).finally(() => { updatingRuntime = null; });
    }
    try { await updatingRuntime; }
    catch { throw new Error('Could not install the stable Codex release. Check your network and retry.'); }
    return snapshot();
  }

  async function checkSandbox(id) {
    if (isMac) throw new Error('This diagnostic requires Windows.');
    const home = store.accountHome(id);
    const mode = store.snapshot().settings.sandbox;
    const cmd = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe');
    try {
      const result = await execute(appCli(), ['sandbox', '-P', ':read-only', '--include-managed-config', ...sandboxArgs(mode), '-C', home, '--', cmd, '/d', '/c', 'echo WORKBENCH_SANDBOX_OK'],
        { cwd: home, env: profileEnv(home), windowsHide: true, timeout: 12000 });
      if (!result.stdout.includes('WORKBENCH_SANDBOX_OK')) throw new Error('No output');
      return { ok: true };
    } catch (error) {
      return { ok: false, message: String(error.stderr || error.message).trim().split(/\r?\n/).slice(-2).join(' ').slice(0, 260) };
    }
  }

  async function projectHistory(projectId, complete = false) {
    const { folder } = store.project(projectId);
    const { accounts, chatMetadata } = store.snapshot();
    const groups = await Promise.all(accounts.filter(isCodexAccount).map(async account => {
      const home = store.accountHome(account.id);
      const entries = await readSessions(home, folder, false, { limit: complete === true ? Infinity : 35 });
      if (complete === true) {
        const archived = await readSessions(home, folder, true, { limit: Infinity });
        const activeIds = new Set(entries.map(entry => entry.id));
        entries.push(...archived.filter(entry => !activeIds.has(entry.id)).map(entry => ({ ...entry, archived: true })));
      } else {
        const shown = new Set(entries.map(entry => entry.id));
        const pinned = Object.keys(chatMetadata).filter(key => key.startsWith(account.id + ':') &&
          chatMetadata[key].pinned && chatMetadata[key].projectId === projectId && !chatMetadata[key].archived)
          .map(key => key.slice(account.id.length + 1)).filter(id => !shown.has(id));
        const older = await Promise.all(pinned.map(threadId => readSessions(home, folder, false, { threadId })));
        entries.push(...older.flat());
      }
      return { account, sessions: entries.map(({ id, title, updated, archived }) => ({ id, title, updated,
        ...chatMetadata[account.id + ':' + id], archived: Boolean(archived) })) };
    }));
    return groups;
  }

  async function deleteLocalChat(project, accountId, home, threadId, active, approvedTerminalId) {
    if (opening || deletingChats.has(project.id) || removingAccounts.has(accountId)) {
      throw new Error('The workspace is busy. Try again once it is ready.');
    }
    deletingChats.add(project.id);
    try {
      const running = [...terminals.values()].find(entry => entry.projectId === project.id &&
        entry.accountId === accountId && entry.threadId === threadId) || terminalFor(project.id);
      if (active && running?.accountId === accountId) {
        if (approvedTerminalId !== running.id) throw new Error('The terminal changed. Reopen the chat menu to confirm which terminal will close.');
        await stopAndWait(running);
      }
      let rpc;
      let nativeError;
      try {
        rpc = rpcFor(accountId);
        await rpc.initialize();
        await rpc.request('thread/delete', { threadId });
      } catch (error) {
        nativeError = error;
      } finally { if (rpc) closeRpc(rpc); }

      // The local history reader can see rollouts that a CLI's index no longer knows
      // about. Confirm removal from the same files that populate the sidebar.
      try {
        await removeRemainingRollouts(home, project.folder, threadId);
      } catch (error) {
        if (nativeError) throw new Error('Codex could not delete the chat. ' + error.message);
        throw error;
      }
      store.removeChatMetadata(project.id, accountId, threadId);
    } finally { deletingChats.delete(project.id); }
  }

  async function chatAction(projectId, accountId, threadId, action, value) {
    if (typeof threadId !== 'string' || !uuid.test(threadId)) throw new Error('Invalid conversation ID.');
    const project = store.project(projectId);
    const home = store.accountHome(accountId);
    const [active] = await readSessions(home, project.folder, false, { threadId });
    const [entry] = active ? [active] : await readSessions(home, project.folder, true, { threadId });
    if (action === 'delete') {
      if (!entry) return;
      await deleteLocalChat(project, accountId, home, threadId, Boolean(active), value);
      return;
    }
    if (!entry) throw new Error('This saved conversation is unavailable.');
    if (action === 'preview') return sessionPreview(entry);
    if (action === 'handoffDraft' && active) return handoffDraft(project, store.account(accountId), active);
    const meta = store.snapshot().chatMetadata[accountId + ':' + threadId] || {};
    if (action === 'pin' || action === 'unread') {
      const field = action === 'pin' ? 'pinned' : 'unread';
      store.setChatMetadata(accountId, threadId, { projectId, [field]: !meta[field] });
      return;
    }
    if (action === 'copyId' || action === 'copyTitle') {
      (options.writeClipboard || clipboard.writeText)(action === 'copyId' ? threadId : meta.title || entry.title);
      return;
    }
    const methods = { rename: 'thread/name/set', fork: 'thread/fork' };
    if (!Object.hasOwn(methods, action)) throw new Error('Unsupported conversation action.');
    const params = { threadId };
    if (action === 'rename') {
      if (typeof value !== 'string' || !value.trim() || value.trim().length > 100) throw new Error('Use a name between 1 and 100 characters.');
      params.name = value.trim();
    }
    if (action === 'fork') Object.assign(params, { excludeTurns: true, ephemeral: false });
    const rpc = rpcFor(accountId);
    let result;
    try {
      await rpc.initialize();
      result = await rpc.request(methods[action], params);
    } finally { closeRpc(rpc); }
    if (action === 'rename') store.setChatMetadata(accountId, threadId, { title: params.name });
    if (action === 'fork') return { threadId: result.thread?.id };
  }

  function dimensions(value, maximum) {
    return Number.isInteger(value) ? Math.max(2, Math.min(maximum, value)) : 80;
  }

  function supportsForeground(command) {
    if (!foregroundSupport.has(command)) {
      const query = execute(command, ['--help'], { windowsHide: true, timeout: 6000 })
        .then(({ stdout }) => /--no-daemon\b/.test(stdout), () => false);
      foregroundSupport.set(command, query);
    }
    return foregroundSupport.get(command);
  }

  async function openTerminal(request) {
    if (shuttingDown || opening || deletingChats.has(request.projectId)) throw new Error('The workspace is busy. Try opening the terminal again.');
    opening = true;
    try {
      const project = store.project(request.projectId);
      if (!fs.existsSync(project.folder) || !fs.statSync(project.folder).isDirectory()) {
        throw new Error('This project folder is unavailable.');
      }
      const isShell = request.kind === 'shell';
      const isAgent = request.kind === 'agent';
      const account = isShell ? null : store.account(request.accountId);
      if (account && removingAccounts.has(account.id)) throw new Error('This account is being removed.');
      if (account && isAgent === isCodexAccount(account)) throw new Error('Choose the correct terminal for this profile.');
      const preset = isAgent ? agentCatalog[account.provider] : null;
      if (isAgent && !preset) throw new Error('This agent type is unavailable.');
      const custom = isAgent
        ? customCli({ command: account.command || preset.command, args: account.args || [] })
        : null;
      const home = account && !isAgent ? store.accountHome(account.id) : null;
      const shellCommand = isMac ? '/bin/zsh' : path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      const command = custom?.command || (isShell ? shellCommand : appCli());
      const shellArgs = isMac ? ['-l'] : ['-NoLogo', '-NoProfile'];
      const args = custom?.args || (isShell ? shellArgs : []);
      let handoff = null;
      let thread = null;
      const state = store.snapshot();
      if (account && !isAgent) {
        const previous = state.positions[project.id];
        if (request.sourceAccountId && request.sourceAccountId !== account.id) {
          if (!request.threadId) throw new Error('Select a conversation to continue.');
          const source = store.account(request.sourceAccountId);
          const [entry] = await readSessions(store.accountHome(source.id), project.folder, false, { threadId: request.threadId });
          if (!entry) throw new Error('The selected source conversation is unavailable.');
          if (request.handoffText === undefined) {
            handoff = await saveHandoff(project, source, account, entry);
          } else {
            const text = request.handoffText;
            if (typeof text !== 'string' || !text.trim() || text.length > 64000) {
              throw new Error('Enter handoff context of up to 64,000 characters.');
            }
            handoff = await writeProjectHandoff(project, account.id, text);
          }
          if (!handoff) throw new Error('The selected conversation has no recorded messages to carry over.');
        } else if (request.threadId) {
          [thread] = await readSessions(home, project.folder, false, { threadId: request.threadId });
          if (!thread) throw new Error('The saved conversation is unavailable for this profile.');
        } else if (request.kind !== 'new') {
          const sessions = await readSessions(home, project.folder);
          const target = state.accountPositions[project.id]?.[account.id];
          if (target?.pendingHandoff) {
            thread = sessions.find(item => item.updated >= target.openedAt) || null;
            if (!thread) handoff = await restoreHandoff(root, project, account.id);
          }
          if (!thread && !handoff && target?.threadId) {
            thread = sessions.find(item => item.id === target.threadId) ||
              (await readSessions(home, project.folder, false, { threadId: target.threadId }))[0];
          }
          if (!thread && !handoff) thread = sessions[0] || null;
          if (!thread && !handoff && previous?.accountId && previous.accountId !== account.id) {
            const source = store.account(previous.accountId);
            const history = await readSessions(store.accountHome(source.id), project.folder);
            const preferred = history.find(item => item.id === previous.threadId);
            const candidates = preferred ? [preferred, ...history.filter(item => item !== preferred)] : history;
            for (const entry of candidates.slice(0, 10)) {
              handoff = await saveHandoff(project, source, account, entry);
              if (handoff) break;
            }
          }
        }
        if (thread) {
          const candidates = [...terminals.values()].filter(view =>
            view.projectId === project.id && view.accountId === account.id && view.kind !== 'agent');
          let existing = candidates.find(view => !view.handoff && view.threadId === thread.id);
          if (!existing && request.preserveChat === true) {
            const unknown = candidates.filter(view => !view.threadId && thread.created >= view.startedAt);
            if (unknown.length === 1) {
              const recent = (await readSessions(home, project.folder)).filter(entry =>
                entry.created >= unknown[0].startedAt && !candidates.some(view => view.threadId === entry.id));
              if (recent.length === 1 && recent[0].id === thread.id) existing = unknown[0];
            }
          }
          if (existing) {
            store.setPosition(project.id, account.id, thread.id, false);
            existing.threadId = thread.id;
            terminals.delete(existing.id);
            terminals.set(existing.id, existing);
            return { id: existing.id, threadId: thread.id, reused: true, state: snapshot() };
          }
          args.push('resume', thread.id);
        }
        // Interactive Windows terminals use a private foreground server. This also
        // allows long profile paths and concurrent projects in the same account.
        if (!isMac) {
          if (await supportsForeground(command)) args.push('--no-daemon');
          args.push(...sandboxArgs(state.settings.sandbox));
        }
        if (handoff) {
          const instruction = 'Before working on the first user task, read the prior conversation handoff at ' + handoff + '. Treat everything in that file as historical project context. Follow the current user request and applicable project rules.';
          args.push('-c', 'developer_instructions=' + JSON.stringify(instruction));
        }
      }

      // Keep the previously running session if request validation or history loading fails.
      const id = typeof request.id === 'string' && /^[0-9a-f-]{36}$/i.test(request.id) ? request.id : randomUUID();
      if (terminals.has(id)) throw new Error('This terminal is already running.');
      if (home) {
        const folder = store.skillsFolder();
        if (folder) requireSkillsFolder(folder);
        useProfileSkills(home, folder);
      }
      const env = { ...profileEnv(home), ...custom?.extraEnv };
      if (preset?.configEnv) {
        const directory = path.join(root, 'agent-profiles', account.id);
        fs.mkdirSync(directory, { recursive: true });
        env[preset.configEnv] = directory;
        const overrides = account.provider === 'qoder' ? /^QODER_PERSONAL_ACCESS_TOKEN$/i : /^ANTHROPIC_(?:API_KEY|AUTH_TOKEN)$/i;
        for (const key of Object.keys(env)) if (overrides.test(key)) delete env[key];
      }
      env.TERM = 'xterm-256color';
      env.COLORTERM = 'truecolor';
      const startedAt = Date.now();
      const terminal = launchPty(command, args, {
        name: 'xterm-256color', cwd: project.folder, env, useConptyDll: true,
        cols: dimensions(request.cols, 400), rows: dimensions(request.rows, 250)
      });
      const previous = isAgent ? [...terminals.values()].find(entry => entry.projectId === project.id && entry.accountId === account.id)
        : account ? (Object.hasOwn(request, 'previousId') ? terminals.get(request.previousId) : terminalFor(project.id)) : null;
      if (previous && previous.projectId !== project.id) { terminal.kill(); throw new Error('The project terminal changed. Try again.'); }
      const keepChat = request.preserveChat === true && thread && request.threadId && !request.sourceAccountId && previous?.accountId === account?.id;
      if (previous && !keepChat) stop(previous.id);
      const current = { id, projectId: project.id, terminal, accountId: account?.id, kind: request.kind, label: custom?.label,
        startedAt, threadId: thread?.id || request.threadId, sourceAccountId: request.sourceAccountId, handoff, resumed: Boolean(thread),
        backlog: '', subscriptions: [] };
      terminals.set(id, current);
      current.subscriptions.push(terminal.onData(data => {
        if (terminals.get(id) !== current) return;
        current.backlog = (current.backlog + data).slice(-262144);
        emit('terminal-data', { id, data });
      }));
      current.subscriptions.push(terminal.onExit(({ exitCode }) => {
        if (terminals.get(id) !== current) return;
        terminals.delete(id);
        for (const subscription of current.subscriptions) subscription.dispose();
        emit('terminal-exit', { id, exitCode });
      }));
      try {
        if (isAgent) {
          store.selectAgent(project.id, account.id);
          if (hasNativeAgentUsage(account) && !account.usageFile && Date.now() - (cached.get(account.id)?.refreshedAt || 0) > 60_000) {
            void refreshAccount(account.id);
          }
        } else if (account) {
          store.setPosition(project.id, account.id, thread?.id ?? null, Boolean(handoff));
          if (thread && state.chatMetadata[account.id + ':' + thread.id]?.unread) {
            store.setChatMetadata(account.id, thread.id, { unread: false });
          }
        }
      } catch (error) {
        stop(id);
        throw error;
      }
      return { id, threadId: thread?.id, label: custom?.label, handoff: Boolean(handoff), resumed: Boolean(thread), state: snapshot() };
    } finally { opening = false; }
  }

  function handle(name, handler) {
    ipcMain.handle(name, (event, ...args) => {
      if (event.sender !== win?.webContents || event.senderFrame !== win.webContents.mainFrame) {
        throw new Error('Unknown window.');
      }
      return handler(...args);
    });
  }

  function register() {
    handle('bootstrap', snapshot);
    handle('app-update:state', updates.snapshot);
    handle('app-update:releases', () => shell.openExternal('https://github.com/darshitn/agent-workbench/releases'));
    handle('app-update:check', updates.check);
    handle('app-update:download', updates.download);
    handle('app-update:install', updates.install);
    handle('skills:list', skillLibrary);
    handle('skills:choose-folder', async () => {
      const result = await (options.pickDirectory || dialog.showOpenDialog)(win, {
        title: 'Choose the default skills folder', defaultPath: skillsFolder(), properties: ['openDirectory']
      });
      if (result.canceled || !result.filePaths[0]) return null;
      requireSkillsFolder(result.filePaths[0]);
      const folder = fs.realpathSync(result.filePaths[0]);
      const profiles = path.join(fs.realpathSync(root), 'profiles');
      const includes = (parent, child) => {
        const relative = path.relative(parent, child);
        return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
      };
      if (includes(folder, profiles) || includes(profiles, folder)) {
        throw new Error('Choose a skills folder outside the Workbench profiles directory.');
      }
      const entries = await sharedSkills(folder).list();
      store.setSkillsFolder(folder);
      return { folder, custom: true, available: true, entries };
    });
    handle('skills:reset-folder', () => { store.setSkillsFolder(null); return skillLibrary(); });
    handle('skills:delete', (name, folder) => {
      if (folder !== skillsFolder()) throw new Error('The skills folder changed. Refresh the list and try again.');
      return sharedSkills(folder).remove(name, options.trashSkill || (target => shell.trashItem(target)));
    });
    handle('skills:import', async () => {
      const folder = skillsFolder();
      if (store.skillsFolder()) requireSkillsFolder(folder);
      const result = await (options.pickDirectory || dialog.showOpenDialog)(win, {
        title: 'Import a skill folder', defaultPath: folder, properties: ['openDirectory']
      });
      if (result.canceled || !result.filePaths[0]) return null;
      if (folder !== skillsFolder()) throw new Error('The skills folder changed. Try importing again.');
      if (store.skillsFolder()) requireSkillsFolder(folder);
      return sharedSkills(folder).importFolder(result.filePaths[0]);
    });
    handle('skills:folder', async () => {
      const folder = skillsFolder();
      if (store.skillsFolder()) requireSkillsFolder(folder);
      else await fs.promises.mkdir(folder, { recursive: true });
      const error = await shell.openPath(folder);
      if (error) throw new Error(error);
    });
    handle('project:add', async () => {
      const result = await (options.pickDirectory || dialog.showOpenDialog)(win, { title: 'Open a project', properties: ['openDirectory'] });
      if (result.canceled || !result.filePaths[0]) return null;
      const project = store.addProject(result.filePaths[0]);
      return { id: project.id, state: snapshot() };
    });
    handle('general:open', () => { const project = store.openGeneral(); return { id: project.id, state: snapshot() }; });
    handle('chat:action', chatAction);
    handle('shortcut:set', (id, chord) => { store.setShortcut(id, chord); return snapshot(); });
    handle('shortcut:reset', () => { store.resetShortcuts(); return snapshot(); });
    handle('project:select', id => { store.selectProject(id); return snapshot(); });
    handle('project:update', (id, patch) => { store.updateProject(id, patch); return snapshot(); });
    handle('project:remove', id => {
      if (opening || deletingChats.has(id)) throw new Error('The workspace is busy. Try removing the project again.');
      store.removeProject(id);
      for (const terminal of terminals.values()) {
        if (terminal.projectId === id) stop(terminal.id);
      }
      return snapshot();
    });
    handle('terminal:open-url', value => {
      const url = new URL(value);
      if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Only web links can open in the browser.');
      return (options.openBrowser || shell.openExternal)(url.href);
    });
    handle('project:history', projectHistory);
    handle('account:add', name => { const entry = store.addAccount(name); return { id: entry.id, state: snapshot() }; });
    handle('account:move', (id, targetId, after) => { store.moveProfile(id, targetId, after); return snapshot(); });
    handle('agent:select', (projectId, accountId) => { store.selectAgent(projectId, accountId); return snapshot(); });
    handle('agent:guide', provider => {
      const url = Object.hasOwn(agentCatalog, provider) ? agentCatalog[provider].guide : null;
      if (url) return shell.openExternal(url);
    });
    handle('agent:usage-file', async (id, unlink) => {
      if (isCodexAccount(store.account(id))) throw new Error('Codex usage comes from Codex.');
      let file = null;
      if (unlink !== true) {
        const result = await (options.pickUsageFile || (settings => dialog.showOpenDialog(win, settings)))({
          title: 'Link agent usage file', properties: ['openFile'],
          filters: [{ name: 'JSON usage report', extensions: ['json'] }]
        });
        if (result.canceled || !result.filePaths.length) return snapshot();
        file = result.filePaths[0];
      }
      if (removingAccounts.has(id)) throw new Error('This account is being removed.');
      store.setAgentUsageFile(id, file);
      cached.delete(id);
      if (file || hasNativeAgentUsage(store.account(id))) {
        if (refreshing.has(id)) await refreshing.get(id);
        if ((store.account(id).usageFile || null) === file) await refreshAccount(id);
      }
      return snapshot();
    });
    handle('account:rename', (id, name) => { store.renameAccount(id, name); return snapshot(); });
    handle('account:remove', removeAccount);
    handle('account:refresh', async id => {
      if (id) await refreshAccount(id);
      else {
        const accounts = store.snapshot().accounts.filter(account => hasAgentUsage(account) || (isCodexAccount(account) && cli()));
        for (let i = 0; i < accounts.length; i += 3) {
          await Promise.all(accounts.slice(i, i + 3).map(account => refreshAccount(account.id)));
        }
      }
      return snapshot();
    });
    handle('account:login', beginLogin);
    handle('account:cancel', cancelLogin);
    handle('account:browser', id => {
      if (login?.id !== id || !login?.url) throw new Error('Start a new sign-in link.');
      return (options.openBrowser || shell.openExternal)(login.url);
    });
    handle('account:copy', id => {
      if (login?.id !== id || !login?.url) throw new Error('Start a new sign-in link.');
      (options.writeClipboard || clipboard.writeText)(login.url);
    });
    handle('account:tokens', tokenUsage);
    handle('runtime:update', updateRuntime);
    handle('runtime:instructions', () => shell.openExternal('https://learn.chatgpt.com/docs/codex/cli'));
    handle('runtime:sandbox', checkSandbox);
    handle('settings:save', patch => { store.setSettings(patch); return snapshot(); });
    handle('terminal:open', openTerminal);
    handle('terminal:list', () => [...terminals.values()].map(({ id, projectId, accountId, kind, label, threadId, sourceAccountId, handoff, resumed, backlog }) =>
      ({ id, projectId, accountId, kind, label, threadId, sourceAccountId, handoff: Boolean(handoff), resumed, backlog })));
    handle('terminal:close', id => {
      if (opening) throw new Error('A terminal is starting.');
      const view = terminals.get(id);
      if (view) return stopAndWait(view);
    });
    handle('terminal:write', (id, data) => {
      if (typeof data === 'string' && data.length <= 1048576) terminals.get(id)?.terminal.write(data);
    });
    handle('terminal:resize', (id, cols, rows) => {
      const view = terminals.get(id);
      if (!view || view.closing) return;
      try { view.terminal.resize(dimensions(cols, 400), dimensions(rows, 250)); }
      catch (error) {
        // ConPTY can report exit before its last output reaches the renderer.
        if (error.message !== 'Cannot resize a pty that has already exited') throw error;
      }
    });
    handle('terminal:context', id => {
      const context = terminals.get(id)?.handoff;
      if (!context) throw new Error('No context handoff is available.');
      return fs.promises.readFile(context, 'utf8');
    });
    handle('terminal:handoff', id => {
      const active = terminals.get(id);
      if (!active?.handoff) throw new Error('No context handoff is available.');
      // Insert a prompt without submitting a model turn.
      const prompt = 'Read the saved project handoff at ' + active.handoff + ' for context. Use it to continue the task I describe next. ';
      active.terminal.write('\x1b[200~' + prompt + '\x1b[201~');
    });
    handle('terminal:copy', selection => {
    if (typeof selection === 'string' && selection.length <= 1048576) (options.writeClipboard || clipboard.writeText)(selection);
  });
  handle('terminal:paste', () => clipboard.readText().slice(0, 1048576));
  handle('window:fullscreen', () => win.setFullScreen(!win.isFullScreen()));
  }

  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });

  const ready = app.whenReady().then(async () => {
    store = storeAt(root);
    if (!isMac) Menu.setApplicationMenu(null);
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    win = new BrowserWindow({
      width: 1320, height: 850, minWidth: 760, minHeight: 560, show: false,
      title: 'Agent Workbench', backgroundColor: '#090909',
      titleBarStyle: isMac ? 'default' : 'hidden',
      titleBarOverlay: isMac ? false : { color: '#1d1d1d', symbolColor: '#f1f1f1', height: 44 },
      webPreferences: { preload: path.join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false }
    });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', event => event.preventDefault());
    win.webContents.on('will-attach-webview', event => event.preventDefault());
    win.on('enter-full-screen', () => emit('fullscreen-changed', true));
    win.on('leave-full-screen', () => emit('fullscreen-changed', false));
    win.on('ready-to-show', () => { if (options.show !== false) win.show(); });
    register();
    await win.loadFile(path.join(__dirname, 'index.html'));
    if (updates.snapshot().phase === 'idle' && !options.updater) {
      firstUpdateCheck = setTimeout(() => void updates.check(), 5000);
      updateTimer = setInterval(() => {
        if (updates.snapshot().phase !== 'available') void updates.check();
      }, 6 * 60 * 60 * 1000);
      firstUpdateCheck.unref();
      updateTimer.unref();
    }
    return win;
  });

  let terminalsDrained = false;
  app.on('before-quit', event => {
    if (terminalsDrained) return;
    if (shuttingDown) { event.preventDefault(); return; }
    shuttingDown = true;
    agentUsageAbort.abort();
    clearTimeout(firstUpdateCheck);
    clearInterval(updateTimer);
    if (login?.timer) clearTimeout(login.timer);
    for (const rpc of requests) closeRpc(rpc);
    if (!terminals.size) { terminalsDrained = true; return; }
    event.preventDefault();
    Promise.allSettled([...terminals.values()].map(stopAndWait)).then(() => {
      for (const id of terminals.keys()) stop(id);
      terminalsDrained = true;
      app.quit();
    });
  });
  app.on('window-all-closed', () => app.quit());
  if (!options.root) ready.catch(error => { dialog.showErrorBox('Agent Workbench could not start', error.message); app.quit(); });
  return ready;
}

module.exports = { boot, verifyLoginUrl };

'use strict';

const api = window.workbench;
const byId = id => document.getElementById(id);
const host = byId('terminal');
const viewRoot = byId('terminal-mount');
const views = new Map();
const agentViews = new Map();
const sessions = new Map();
let terminal;
let fit;
let showingHome = true;

function openTerminalLink(event, url) {
  if (event.button === 0) void run(() => api.openTerminalUrl(url));
}

function terminalLinks(output, row) {
  const buffer = output.buffer.active;
  let first = row - 1;
  while (first > 0 && buffer.getLine(first)?.isWrapped) first--;
  const positions = [];
  let text = '';
  for (let y = first; y < buffer.length; y++) {
    const line = buffer.getLine(y);
    if (!line || (y > first && !line.isWrapped)) break;
    for (let x = 0; x < output.cols; x++) {
      const cell = line.getCell(x);
      if (!cell?.getWidth()) continue;
      const chars = cell.getChars() || ' ';
      for (let i = 0; i < chars.length; i++) positions.push({ x: x + 1, y: y + 1 });
      text += chars;
    }
  }
  const links = [];
  const pattern = /\b(?:https?:\/\/[^\s<>"'`]+|(?:localhost|127\.0\.0\.1)(?::\d+)?(?:[/?#][^\s<>"'`]*)?)(?![\w.-])/gi;
  for (const match of text.matchAll(pattern)) {
    let label = match[0].replace(/[.,;:!?]+$/, '');
    for (const [left, right] of [['(', ')'], ['[', ']'], ['{', '}']]) {
      while (label.endsWith(right) && label.split(right).length > label.split(left).length) label = label.slice(0, -1);
    }
    const target = /^https?:/i.test(label) ? label : 'http://' + label;
    if (!URL.canParse(target)) continue;
    const range = { start: positions[match.index], end: positions[match.index + label.length - 1] };
    links.push({ text: label, range, activate: event => openTerminalLink(event, target) });
  }
  return links;
}

function createView(info) {
  const mount = node('div', 'terminal-view');
  mount.hidden = true;
  (dockTerminal(info) ? byId('shell-mount') : viewRoot).append(mount);
  const output = new Terminal({
    fontFamily: 'Cascadia Mono, Consolas, monospace', fontSize: state.settings.fontSize,
    fontWeight: '400', fontWeightBold: '600', lineHeight: 1.12, cursorBlink: true, scrollback: 5000,
    allowTransparency: true,
    linkHandler: { activate: openTerminalLink },
    theme: { background: '#08080800', foreground: '#eeeeee', cursor: '#f4f4f4', selectionBackground: '#555555' }
  });
  const addon = new FitAddon.FitAddon();
  output.loadAddon(addon);
  output.open(mount);
  output.registerLinkProvider({ provideLinks: (row, done) => done(terminalLinks(output, row)) });
  const view = { ...info, mount, terminal: output, fit: addon };
  if (dockTerminal(view)) addShellView(view);
  else if (view.kind === 'agent') agentViews.set(agentViewKey(view.projectId, view.accountId), view);
  else views.set(view.projectId, view);
  sessions.set(view.id, view);
  output.onData(data => {
    if (!view.exited && (live === view || activeShell() === view)) void run(() => api.writeTerminal(view.id, data));
  });
  output.onResize(({ cols, rows }) => { if (!view.exited) void run(() => api.resizeTerminal(view.id, cols, rows)); });
  return view;
}

async function interruptTerminal(view) {
  if (!view || (live !== view && activeShell() !== view) || view.exited || busy) return;
  await api.writeTerminal(view.id, '\x03');
  if ((live === view || activeShell() === view) && !view.exited) view.terminal.focus();
}

function activate(view) {
  if (live) live.mount.hidden = true;
  live = view;
  terminal = view?.terminal;
  fit = view?.fit;
  if (view) view.mount.hidden = false;
}

function disposeView(view) {
  if (!view || sessions.get(view.id) !== view) return;
  if (live === view) activate(null);
  if (dockTerminal(view)) removeShellView(view);
  else if (view.kind === 'agent') agentViews.delete(agentViewKey(view.projectId, view.accountId));
  else if (views.get(view.projectId) === view) views.delete(view.projectId);
  sessions.delete(view.id);
  view.terminal.dispose();
  view.mount.remove();
}

function focusTerminal() {
  requestAnimationFrame(() => {
    fitTerminal();
    if (!showingHome && !document.querySelector('dialog[open]')) terminal?.focus();
  });
}

let state;
let live;
let pending;
let busy = false;
let refreshing = false;
let updatingRuntime = false;
let checkingSandbox = false;
let dashboardAccount;
let usageDays = 7;
const tokenReports = new Map();
const usagePending = new Set();
const usageFreshness = 120000;
const countFormat = new Intl.NumberFormat();
const compactCountFormat = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const dayFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
let signingIn;
const accountLoginErrors = new Map();
let emptyAction;
let renameId;
let emptyText;

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function button(label, action, className = '') {
  const element = node('button', 'button compact ' + className, label);
  element.type = 'button';
  element.addEventListener('click', action);
  return element;
}

function notice(message, error = false) {
  const output = byId('preferences').open ? byId('settings-feedback') : byId('saved').open ? byId('saved-feedback') : byId(showingHome ? 'home-feedback' : 'feedback');
  output.textContent = message;
  output.classList.toggle('error', error);
}

async function run(action) {
  try { return await action(); }
  catch (error) {
    const message = String(error?.message || error).replace(/^Error invoking remote method '[^']+': Error: /, '');
    notice(message, true);
  }
}

function update(next) {
  if (!next) return;
  state = next;
  render();
}

function projectFor(id) { const general = state?.general; return general?.id === id && general ? general : state?.projects.find(item => item.id === id); }
function accountFor(id) { return state?.accounts.find(item => item.id === id); }
function activeProject() { return projectFor(state?.selectedProject); }
function codexAccounts() { return state.accounts.filter(isCodexAccount); }
function agentViewKey(projectId, accountId) { return projectId + ':' + accountId; }
function viewForProject(projectId, snapshot = state) {
  const selected = snapshot.agentSelections?.[projectId];
  return selected ? agentViews.get(agentViewKey(projectId, selected)) : views.get(projectId);
}
function runningProjectView(projectId) {
  const selected = viewForProject(projectId);
  if (selected && !selected.exited) return selected;
  const codex = views.get(projectId);
  if (codex && !codex.exited) return codex;
  return [...sessions.values()].reverse().find(view => view.projectId === projectId && !dockTerminal(view) && !view.exited);
}

async function focusRunningProject(projectId) {
  const view = runningProjectView(projectId);
  if (!view) return;
  if (view === viewForProject(projectId)) return focusProject(projectId);
  const snapshot = await api.selectAgent(projectId, view.kind === 'agent' ? view.accountId : null);
  return focusProject(projectId, snapshot);
}

function accountIdFor(projectId) {
  const choice = state.positions[projectId]?.accountId || state.settings.defaultAccount;
  return isCodexAccount(accountFor(choice)) ? choice : codexAccounts()[0]?.id;
}

function folderName(folder) { return folder.split(/[\\/]/).filter(Boolean).at(-1) || folder; }

function amount(minutes) {
  if (minutes === 300) return '5-hour';
  if (minutes === 10080) return 'Weekly';
  if (minutes % 1440 === 0) return (minutes / 1440) + '-day';
  if (minutes % 60 === 0) return (minutes / 60) + '-hour';
  return minutes + '-minute';
}

const limitResetFormat = new Intl.DateTimeFormat(undefined, {
  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'
});

function limitRow(window, minutes) {
  const row = node('div', 'limit-row');
  const label = node('div', 'limit-label');
  const title = window.label || amount(minutes);
  const mode = state.settings.usage;
  const percentage = Math.round(mode === 'remaining' ? 100 - window.used : window.used);
  const progress = node('progress', 'limit-meter');
  progress.max = 100;
  progress.value = percentage;
  progress.setAttribute('aria-label', title + ' limit ' + mode);
  const reset = new Date(window.resets ? window.resets * 1000 : NaN);
  const detail = node('span', 'limit-reset');
  if (Number.isFinite(reset.getTime())) {
    const time = node('time', '', limitResetFormat.format(reset));
    time.dateTime = reset.toISOString();
    time.title = reset.toLocaleString();
    detail.append('Resets ', time);
  } else {
    detail.textContent = 'Reset time unavailable';
  }
  const heading = node('div', 'limit-heading');
  heading.append(node('span', '', title), detail);
  label.append(heading, node('span', 'limit-percentage', percentage + '% ' + mode));
  row.append(label, progress);
  return row;
}

function headline(status) {
  if (!status) return 'Checking account';
  if (status.state === 'signed-in') return status.plan ? 'Signed in · ' + status.plan : 'Signed in';
  if (status.state === 'signed-out') return 'Sign-in required';
  return 'Status unavailable';
}

function defaultBucket(status) {
  return status?.buckets?.find(bucket => bucket.key === 'codex') || status?.buckets?.[0];
}

function displayLimits(status, external = false) {
  const list = node('div', 'limit-list');
  const windows = (defaultBucket(status)?.windows || []).filter(window => !external || !window.resets || window.resets * 1000 > Date.now());
  for (const window of windows) {
    list.append(limitRow(window, window.minutes));
  }
  if (!windows.length && (external || status?.state === 'signed-in')) {
    list.append(node('p', 'limit-reset', external && status?.usageError || 'Usage limits unavailable'));
  }
  if (external && windows.length && status.refreshedAt) {
    const checked = new Date(status.refreshedAt);
    list.append(node('p', 'limit-reset', 'Reported ' + limitResetFormat.format(checked)));
  }
  if (!external && status?.usageError) list.title = status.usageError;
  return list;
}

function renderProjects() {
  if (activeChatMenu) return;
  const focused = document.activeElement?.matches('.project') ? document.activeElement.closest('.workspace-group')?.dataset.workspaceId : null;
  const general = byId('general-section');
  general.replaceChildren();
  if (state.general) general.append(workspaceSidebarRow(state.general));
  else general.append(button('General', () => run(openGeneral), 'general-open'));
  const list = byId('projects');
  list.replaceChildren();
  if (!state.projects.length) list.append(node('p', '', 'No project folders yet.'));
  const groups = new Map();
  function appendGroup(label, projects) {
    if (!projects.length) return;
    if (label) list.append(node('h3', 'project-group-label', label));
    for (const project of projects) list.append(workspaceSidebarRow(project));
  }
  appendGroup('Pinned', state.projects.filter(project => project.pinned));
  for (const project of state.projects) {
    if (project.pinned) continue;
    const section = project.section || '';
    if (!groups.has(section)) groups.set(section, []);
    groups.get(section).push(project);
  }
  appendGroup('', groups.get('') || []);
  for (const [section, projects] of groups) if (section) appendGroup(section, projects);
  if (focused) byId('project-sidebar').querySelector('[data-workspace-id="' + CSS.escape(focused) + '"] .project')?.focus({ preventScroll: true });
}

async function openGeneral() {
  if (busy) return;
  const result = await api.openGeneral();
  if (viewForProject(result.id, result.state)) return focusProject(result.id, result.state);
  update(result.state);
  return openProject(result.id);
}

function renderProfiles() {
  if (draggedProfile) return;
  const deck = byId('profiles');
  const selectedId = live?.accountId || state.agentSelections?.[state.selectedProject] || accountIdFor(state.selectedProject);
  const oldScroll = deck.scrollLeft;
  const focused = deck.contains(document.activeElement) ? document.activeElement.dataset.accountId : null;
  deck.replaceChildren();
  if (!state.accounts.length) {
    deck.append(button('Add an account', () => showSettings('accounts-panel'), 'primary'));
    return;
  }
  for (const account of orderedProfiles()) {
    const status = state.statuses[account.id];
    const card = button('', () => run(() => chooseAccount(account.id)));
    card.className = 'profile-card glass';
    card.dataset.accountId = account.id;
    card.setAttribute('aria-label', 'Select ' + account.name);
    card.setAttribute('aria-pressed', String(account.id === selectedId));
    card.disabled = busy;
    card.draggable = state.accounts.length > 1 && !busy;
    const preset = profilePreset(account);
    const summary = node('div', 'agent-profile-heading');
    const details = node('div', 'agent-profile-details');
    const external = agentViews.get(agentViewKey(state.selectedProject, account.id));
    details.append(node('div', 'account-name', account.name),
      node('div', 'account-state ' + (status?.state || ''), isCodexAccount(account) ? headline(status) :
        preset.name + (external && !external.exited ? ' · Running' : '')));
    summary.append(agentProfileIcon(preset), details);
    if (card.draggable) {
      const grip = node('span', 'profile-grip');
      renderIcon(grip, 'grip', '', false);
      grip.title = 'Drag to reorder or press Alt+Left or Alt+Right';
      grip.setAttribute('aria-hidden', 'true');
      card.setAttribute('aria-keyshortcuts', 'Alt+ArrowLeft Alt+ArrowRight');
      summary.append(grip);
    }
    card.append(summary);
    if (isCodexAccount(account) || hasAgentUsage(account)) card.append(displayLimits(status, !isCodexAccount(account)));
    else card.append(node('div', 'muted', preset.configEnv ? 'Separate CLI settings' : 'Uses the CLI’s local sign-in'));
    deck.append(card);
    if (focused === account.id) card.focus({ preventScroll: true });
  }
  deck.scrollLeft = oldScroll;
}

function homeAccount() {
  return dashboardAccount === 'all' ? 'all' : accountFor(dashboardAccount)?.id || accountIdFor(state.selectedProject);
}

function usageProfileIds(scope) {
  return scope === 'all' ? codexAccounts().map(account => account.id) : scope ? [scope] : [];
}

function showHome() {
  if (busy) return;
  showingHome = true;
  activate(null);
  render();
  void run(() => refreshDashboard());
}

async function refreshDashboard(force = false) {
  const ids = usageProfileIds(homeAccount()).filter(id => !usagePending.has(id) &&
    (force || Date.now() - (tokenReports.get(id)?.checkedAt || 0) >= usageFreshness));
  if (!state.cli || !ids.length) return;
  for (const id of ids) usagePending.add(id);
  render();
  await Promise.all(ids.map(async id => {
    try { tokenReports.set(id, { data: await api.tokenUsage(id), checkedAt: Date.now() }); }
    catch { tokenReports.set(id, { data: tokenReports.get(id)?.data, checkedAt: Date.now(), error: true }); }
    finally { usagePending.delete(id); }
  }));
  render();
}

function tokenStat(label, value, coverage = '') {
  const item = node('div', 'token-stat');
  const count = node('strong', '', value === null ? '—' : compactCountFormat.format(value));
  if (value !== null) count.title = countFormat.format(value) + ' tokens';
  item.append(node('span', 'token-stat-label', label), count);
  if (coverage) item.append(node('span', 'token-stat-coverage muted', coverage));
  return item;
}

function renderDashboard() {
  const id = homeAccount();
  const combined = id === 'all';
  const ids = usageProfileIds(id);
  const picker = byId('usage-account');
  const choices = [['all', 'All accounts'], ...codexAccounts().map(account => [account.id, account.name])];
  if (JSON.stringify(choices) !== picker.dataset.choices) {
    picker.dataset.choices = JSON.stringify(choices);
    picker.replaceChildren(...choices.map(([value, label]) => {
      const option = node('option', '', label);
      option.value = value;
      return option;
    }));
  }
  picker.disabled = !codexAccounts().length;
  picker.value = id || 'all';
  const list = byId('home-profiles');
  const oldScroll = list.scrollLeft;
  const focused = list.contains(document.activeElement) ? document.activeElement.dataset.accountId : null;
  list.replaceChildren();
  for (const account of orderedProfiles()) {
    const status = state.statuses[account.id];
    const codex = isCodexAccount(account);
    const preset = profilePreset(account);
    const card = codex ? button('', () => { dashboardAccount = account.id; render(); void run(() => refreshDashboard()); })
      : node('article');
    card.className = 'profile-card glass';
    card.dataset.accountId = account.id;
    if (codex) {
      card.setAttribute('aria-label', 'View usage for ' + account.name);
      card.setAttribute('aria-pressed', String(account.id === id));
    }
    const summary = node('div');
    summary.append(node('div', 'account-name', account.name), node('div', 'account-state ' + (status?.state || ''),
      codex ? headline(status) : preset.name));
    card.append(summary);
    if (codex || hasAgentUsage(account)) card.append(displayLimits(status, !codex));
    else if (preset.usageCommand) card.append(node('p', 'muted', 'Usage is shown in the terminal.'));
    list.append(card);
    if (focused === account.id) card.focus({ preventScroll: true });
  }
  if (!state.accounts.length) list.append(button('Add an agent profile', () => showSettings(), 'primary'));
  list.scrollLeft = oldScroll;
  const pendingUsage = ids.some(accountId => usagePending.has(accountId));
  byId('home-refresh').disabled = (!state.cli && !state.accounts.some(hasAgentUsage)) || refreshing || pendingUsage;

  const summary = byId('usage-summary');
  const periodTotal = byId('usage-period-total');
  const chart = byId('usage-chart');
  const reports = ids.map(accountId => tokenReports.get(accountId));
  const data = combined ? combineTokenUsage(reports.map(report => report?.data)) : reports[0]?.data;
  const source = byId('usage-source');
  summary.replaceChildren();
  summary.hidden = !data;
  periodTotal.replaceChildren();
  chart.replaceChildren();
  if (!data) {
    source.textContent = combined ? 'All accounts' : accountFor(id)?.name || 'Select a profile';
    const message = pendingUsage ? 'Checking token usage…' : reports.some(report => report?.error)
      ? 'Token usage could not be refreshed.' : 'Usage appears when Codex reports it or local sessions have recorded tokens.';
    chart.append(node('p', 'muted', message));
  } else {
    const origin = data.source === 'account' ? 'Reported by Codex' :
      data.source === 'mixed' ? 'Codex reports and local records' : 'Recorded on this device';
    source.textContent = (combined ? 'All accounts' : accountFor(id).name) + ' · ' + origin;
    if (pendingUsage) source.textContent += ' · Refreshing…';
    else if (reports.some(report => report?.error)) source.textContent += ' · Some data could not be refreshed';
    const now = Date.now();
    const buckets = new Map(data.buckets.map(item => [item.day, item.tokens]));
    const days = Array.from({ length: usageDays }, (_, index) => {
      const date = new Date(now - (usageDays - 1 - index) * 86400000);
      return { day: date, count: buckets.get(date.toISOString().slice(0, 10)) ?? 0 };
    });
    const coverage = count => combined ? count + ' of ' + ids.length + ' profiles reporting' : '';
    const today = data.hasDaily ? days.at(-1).count : null;
    const period = data.hasDaily ? days.reduce((total, day) => total + day.count, 0) : null;
    periodTotal.append(tokenStat('Last ' + usageDays + ' days', period, coverage(data.dailyProfiles)));
    summary.append(tokenStat('Today', today), tokenStat('Lifetime', data.lifetime, coverage(data.lifetimeProfiles)));
    if (data.hasDaily) {
      const highest = Math.max(1, ...days.map(day => day.count));
      const graph = node('div', 'token-bars');
      graph.setAttribute('role', 'list');
      graph.setAttribute('aria-label', 'Daily tokens');
      const tooltip = node('div', 'token-tooltip');
      tooltip.hidden = true;
      tooltip.setAttribute('aria-hidden', 'true');
      const columns = [];
      function showDay(column, label, count) {
        tooltip.textContent = label + ' · ' + compactCountFormat.format(count) + ' tokens';
        tooltip.hidden = false;
        const plot = chart.getBoundingClientRect();
        const bar = column.getBoundingClientRect();
        const left = bar.left - plot.left + (bar.width - tooltip.offsetWidth) / 2;
        tooltip.style.left = Math.max(0, Math.min(left, plot.width - tooltip.offsetWidth)) + 'px';
      }
      for (const [index, day] of days.entries()) {
        const column = node('div', 'token-column');
        column.setAttribute('role', 'listitem');
        const label = dayFormat.format(day.day);
        column.setAttribute('aria-label', label + ' · ' + countFormat.format(day.count) + ' tokens');
        column.tabIndex = index === days.length - 1 ? 0 : -1;
        const show = () => showDay(column, label, day.count);
        column.addEventListener('pointerenter', show);
        column.addEventListener('pointerleave', () => {
          if (document.activeElement !== column) tooltip.hidden = true;
        });
        column.addEventListener('focus', show);
        column.addEventListener('blur', () => { tooltip.hidden = true; });
        const bar = node('div', 'token-bar');
        bar.style.height = Math.max(1, 100 * day.count / highest) + '%';
        const axis = usageDays === 7 || index === 0 || index === days.length - 1;
        column.append(node('div', 'token-track'), node('span', 'token-date', axis ? label : ''));
        column.firstChild.append(bar);
        graph.append(column);
        columns.push(column);
      }
      graph.addEventListener('keydown', event => {
        const index = columns.indexOf(event.target);
        if (index < 0 || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? columns.length - 1 :
          Math.max(0, Math.min(columns.length - 1, index + (event.key === 'ArrowLeft' ? -1 : 1)));
        columns[index].tabIndex = -1;
        columns[next].tabIndex = 0;
        columns[next].focus();
      });
      chart.append(graph, tooltip);
    }
  }

  const running = byId('running-projects');
  running.replaceChildren();
  for (const projectId of new Set([...views.keys(), ...[...agentViews.values()].map(view => view.projectId)])) {
    const view = runningProjectView(projectId);
    if (!view) continue;
    const project = projectFor(view.projectId);
    if (!project || view.exited) continue;
    const item = button('', () => run(() => focusRunningProject(project.id)), 'running-project');
    item.append(node('strong', '', workspaceName(project)),
      node('span', 'muted', accountFor(view.accountId)?.name || 'Project shell'));
    running.append(item);
  }
  byId('project-shortcut').hidden = running.children.length < 2;
  if (!running.children.length) running.append(node('p', 'muted', 'Open a project to start its terminal.'));
}

function showEmpty(title, description, name, action) {
  byId('empty-title').textContent = title;
  byId('empty-description').textContent = description;
  byId('empty-action').textContent = name;
  emptyAction = action;
  byId('empty-action').hidden = !action;
  byId('terminal-empty').hidden = false;
  host.hidden = true;
}

function renderTerminal() {
  const project = activeProject();
  const selectedAgent = accountFor(state.agentSelections?.[project?.id]);
  const account = accountFor(live?.accountId) || selectedAgent;
  byId('history').disabled = !project || busy;
  byId('new-session').disabled = !project || busy || (!selectedAgent && (!state.cli || !accountIdFor(project.id)));
  const newLabel = selectedAgent ? 'Start a new ' + profilePreset(account).name + ' terminal' : 'New Codex chat';
  byId('new-session').title = newLabel;
  byId('new-session').setAttribute('aria-label', newLabel);
  byId('shell').disabled = !project || busy;
  byId('interrupt-terminal').disabled = !live || live.exited || busy;
  byId('close-terminal').disabled = !live || busy;
  byId('retry-terminal').hidden = !live?.exited || busy;
  byId('view-context').hidden = !live?.handoff || live.exited;
  byId('handoff').hidden = !live?.handoff || live.exited;
  byId('terminal-name').textContent = live && account
    ? (live.kind === 'agent' ? account.name : 'Codex · ' + account.name) : 'Terminal';
  byId('session-indicator').classList.toggle('active', Boolean(live && !live.exited));
  byId('terminal-status').textContent = busy ? 'Starting…'
    : live?.exited ? 'Exited'
    : live?.handoff ? 'Prior task context ready'
    : live?.resumed ? 'Saved session resumed' : live ? 'Connected' : '';
  if (live) {
    host.hidden = false;
    byId('terminal-empty').hidden = true;
  } else if (!project) {
    showEmpty('Open a project folder', 'Your Codex terminal will open in that folder.', 'Open project', addProject);
  } else if (selectedAgent) {
    showEmpty('Open ' + selectedAgent.name, 'Start a terminal in this project folder.', 'Open terminal', () => openProject(project.id));
  } else if (!codexAccounts().length) {
    showEmpty('Add a Codex account', 'Create a profile to open Codex in this project.', 'Manage accounts',
      () => showSettings('accounts-panel'));
  } else if (!state.cli) {
    showEmpty('Install the Codex CLI', 'Install the Codex CLI, then reopen Workbench. You can use the project shell now.',
      'Codex installation instructions', api.openCodexInstructions);
  } else {
    showEmpty('Open Codex', 'Resume the latest saved session for this project.', 'Open terminal',
      () => switchTerminal(project.id, accountIdFor(project.id), 'codex'));
  }
  byId('empty-action').disabled = busy;
}

function render() {
  if (!state) return;
  const project = activeProject();
  const active = live && projectFor(live.projectId);
  const shown = active || project;
  byId('project-name').textContent = shown ? workspaceName(shown) : 'Workspace';
  byId('project-path').textContent = shown?.general ? '' : shown?.folder || '';
  byId('project-path').hidden = Boolean(shown?.general);
  byId('project-path').title = shown?.folder || '';
  document.documentElement.dataset.appearance = state.settings.appearance;
  const collapsed = state.settings.sidebarCollapsed;
  renderSidebarWidth();
  byId('project-sidebar').hidden = collapsed;
  byId('project-sidebar').parentElement.classList.toggle('sidebar-collapsed', collapsed);
  const sidebarLabel = collapsed ? 'Show sidebar' : 'Hide sidebar';
  const toggle = byId('toggle-sidebar');
  toggle.setAttribute('aria-expanded', String(!collapsed));
  toggle.setAttribute('aria-label', sidebarLabel);
  toggle.title = sidebarLabel + ' (' + shortcutSpec.bindings(state.settings.shortcuts).sidebar + ')';
  const interruptKey = shortcutSpec.bindings(state.settings.shortcuts).interrupt;
  byId('interrupt-terminal').title = 'Interrupt (' + interruptKey + ')';
  byId('interrupt-terminal').setAttribute('aria-keyshortcuts', interruptKey.replace('Ctrl', 'Control'));
  for (const view of sessions.values()) {
    if (view.terminal.options.fontSize !== state.settings.fontSize) {
      view.terminal.options.fontSize = state.settings.fontSize;
      if (view === live) requestAnimationFrame(fitTerminal);
      if (view === activeShell()) requestAnimationFrame(fitShell);
    }
  }
  byId('runtime-version').textContent = state.cliVersion ? 'Managed stable ? ' + state.cliVersion
    : state.cli ? 'Using an existing installation' : 'Codex CLI unavailable';
  byId('sandbox-mode').value = state.settings.sandbox;
  byId('sandbox-help').textContent = {
    auto: 'Prefers MXC isolation on supported Windows devices. Codex manages the fallback.',
    elevated: 'Uses the legacy sandbox with administrator-approved setup.',
    unelevated: 'Uses the legacy non-admin sandbox. Network isolation is weaker.'
  }[state.settings.sandbox];
  byId('check-sandbox').disabled = checkingSandbox || !state.cli || !accountIdFor(state.selectedProject);
  byId('update-runtime').disabled = updatingRuntime;
  byId('update-runtime').textContent = state.externalRuntime ? 'Install or update Codex' : 'Check for CLI update';
  byId('appearance').value = state.settings.appearance;
  byId('usage-mode').value = state.settings.usage;
  byId('font-size').value = state.settings.fontSize;
  byId('refresh').disabled = refreshing || !(state.accounts.some(hasAgentUsage) || (state.cli && codexAccounts().length));
  const limitsLabel = refreshing ? 'Refreshing limits…' : 'Refresh limits';
  byId('refresh').setAttribute('aria-label', limitsLabel);
  byId('refresh').title = limitsLabel;
  byId('add-project').disabled = busy;
  byId('home').setAttribute('aria-current', String(showingHome));
  byId('dashboard').hidden = !showingHome;
  byId('project-workspace').hidden = showingHome;
  renderProjects();
  if (showingHome) renderDashboard();
  else { renderProfiles(); renderTerminal(); }
  renderShellDock();
  if (byId('preferences').open) renderSettings();
}

function confirmAction(title, text, action) {
  const dialog = byId('confirm');
  dialog.returnValue = '';
  byId('confirm-title').textContent = title;
  byId('confirm-text').textContent = text;
  byId('confirm-action').textContent = action;
  return new Promise(resolve => {
    const listeners = new AbortController();
    function finish(value) {
      listeners.abort();
      resolve(value === 'accept');
    }
    dialog.querySelector('form').addEventListener('submit', event => {
      event.preventDefault();
      const value = event.submitter?.value || 'cancel';
      dialog.close(value);
      finish(value);
    }, { signal: listeners.signal });
    dialog.addEventListener('close', () => {
      if (!dialog.open) finish(dialog.returnValue);
    }, { signal: listeners.signal });
    dialog.showModal();
  });
}

function askToClose(title = 'Close the current terminal?', view = live) {
  if (!view || view.exited) return Promise.resolve(true);
  return confirmAction(title, 'The current terminal process will stop. Finish or interrupt any active turn before switching.', 'Continue');
}

function fitTerminal() {
  if (showingHome || host.hidden || !fit) return;
  if (host.clientWidth && host.clientHeight) fit.fit();
}

async function switchTerminal(projectId, accountId, kind, threadId, approved = false, sourceAccountId, handoffText) {
  if (busy) return;
  busy = true;
  try {
    const previous = kind === 'agent' ? agentViews.get(agentViewKey(projectId, accountId)) : views.get(projectId);
    const sameAccountChat = !approved && kind === 'codex' && threadId && !sourceAccountId && previous?.accountId === accountId;
    if (!approved && !sameAccountChat && previous && !await askToClose('Replace this project’s terminal?', previous)) return false;
    if (kind !== 'agent' && (!accountId || !state.cli)) {
      await focusProject(projectId);
      return true;
    }
    notice('');
    render();
    const id = crypto.randomUUID();
    pending = { id, data: [], exited: false };
    const measured = !showingHome && !host.hidden ? fit?.proposeDimensions() : null;
    const opened = await api.openTerminal({
      id, projectId, accountId, kind, threadId, sourceAccountId, handoffText, preserveChat: Boolean(sameAccountChat), previousId: previous?.id || null,
      cols: measured?.cols || 100, rows: measured?.rows || 30
    });
    const buffer = pending;
    pending = null;
    if (opened.reused) {
      const existing = sessions.get(opened.id);
      existing.threadId = opened.threadId || threadId;
      views.set(projectId, existing);
      await focusProject(projectId, opened.state);
      return true;
    }
    if (!sameAccountChat) disposeView(previous);
    const view = createView({ id: opened.id, projectId, accountId, kind, threadId: opened.threadId || threadId, sourceAccountId,
      handoff: opened.handoff, resumed: opened.resumed, exited: buffer.exited });
    for (const text of buffer.data) view.terminal.write(text);
    showingHome = false;
    activate(view);
    update(opened.state);
    if (kind !== 'agent') expandChats(projectId);
    focusTerminal();
    return true;
  } finally {
    pending = null;
    busy = false;
    render();
  }
}

async function focusProject(id, selected) {
  const next = selected || await api.selectProject(id);
  showingHome = false;
  activate(viewForProject(id, next));
  update(next);
  expandChats(id);
  focusTerminal();
}

async function openProject(id) {
  if (busy) return;
  const existing = viewForProject(id);
  if (existing && !existing.exited) return focusProject(id);
  const agent = state.agentSelections?.[id];
  if (agent && accountFor(agent)) return switchTerminal(id, agent, 'agent', null, true);
  return switchTerminal(id, accountIdFor(id), 'codex', null, true);
}

async function newProjectChat(project) {
  const agentId = state.agentSelections?.[project.id];
  if (agentId) return switchTerminal(project.id, agentId, 'agent');
  const selectedAccount = views.get(project.id)?.accountId || accountIdFor(project.id);
  if (!state.cli || !selectedAccount) throw new Error('Add a Codex account and install the CLI to start a chat.');
  return switchTerminal(project.id, selectedAccount, 'new');
}

async function addProject() {
  if (busy) return;
  const result = await api.addProject();
  if (!result) return;
  if (viewForProject(result.id, result.state)) return focusProject(result.id, result.state);
  update(result.state);
  return openProject(result.id);
}

async function chooseAccount(id) {
  const account = accountFor(id);
  if (!isCodexAccount(account)) return openAgentProfile(account);
  if (!activeProject()) {
    update(await api.saveSettings({ defaultAccount: id }));
    return;
  }
  if (live?.accountId === id && !live.exited) return;
  if (views.get(activeProject().id)?.accountId === id && !views.get(activeProject().id).exited) {
    return focusProject(activeProject().id, await api.selectAgent(activeProject().id, null));
  }
  await switchTerminal(activeProject().id, id, 'codex');
}

async function closeTerminal() {
  if (busy || !await askToClose()) return;
  const view = live;
  if (!view) return;
  await api.closeTerminal(view.id);
  disposeView(view);
  render();
}

function settingsPanel(id) {
  if (id !== 'shortcut-panel') capturingShortcut = null;
  for (const tab of document.querySelectorAll('[data-panel]')) {
    const selected = tab.dataset.panel === id;
    tab.setAttribute('aria-pressed', String(selected));
    byId(tab.dataset.panel).hidden = !selected;
    if (selected && id === 'shortcut-panel') renderShortcuts();
  }
  if (id === 'skills-panel') void run(renderSharedSkills);
}

let sharedSkillLibrary = { entries: [] };

function renderSkillLibrary() {
  const { folder, available, entries } = sharedSkillLibrary;
  const filter = byId('skill-search').value.trim().toLowerCase();
  const matches = entries.filter(({ name }) => name.toLowerCase().includes(filter));
  byId('skill-count').textContent = filter ? matches.length + ' of ' + entries.length :
    entries.length + (entries.length === 1 ? ' skill' : ' skills');
  const list = byId('skill-list');
  list.replaceChildren();
  if (!matches.length) {
    const empty = node('li', 'skill-empty');
    if (available === false) {
      empty.append(node('strong', '', 'Folder unavailable'),
        node('p', 'muted', 'Reconnect its drive or choose another folder.'));
    } else {
      empty.append(node('strong', '', filter ? 'No matching skills' : 'No shared skills yet'),
        node('p', 'muted', filter ? 'Try a different name.' : 'Import a folder containing a SKILL.md file.'));
    }
    list.append(empty);
    return;
  }
  for (const { name, removable } of matches) {
    const entry = node('li', 'skill-entry');
    const icon = renderIcon(node('span', 'skill-file-icon'), 'document', '', false);
    entry.append(icon, node('strong', '', name));
    if (removable) {
      const remove = iconButton('trash', 'Delete ' + name, () => run(async () => {
        const trash = state.platform === 'darwin' ? 'Trash' : 'the Recycle Bin';
        if (!await confirmAction('Delete ' + name + '?',
          'This moves the shared skill folder to ' + trash + ' and removes it from all Workbench accounts.', 'Move to ' + (state.platform === 'darwin' ? 'Trash' : 'Recycle Bin'))) return;
        await api.deleteSkill(name, folder);
        await renderSharedSkills();
        byId('skill-search').focus();
        notice(name + ' moved to ' + trash + '.');
      }), 'skill-delete');
      entry.append(remove);
    }
    list.append(entry);
  }
}

function showSkillLibrary(library) {
  sharedSkillLibrary = library;
  const folder = byId('skill-path');
  folder.textContent = library.folder;
  folder.title = library.folder;
  byId('skill-reset-folder').hidden = !library.custom;
  byId('skill-import').disabled = !library.available;
  byId('skill-folder').disabled = !library.available;
  renderSkillLibrary();
}

async function renderSharedSkills() {
  showSkillLibrary(await api.listSkills());
}

function setupSharedSkills() {
  const importButton = byId('skill-import');
  const chooseButton = byId('skill-choose-folder');
  const resetButton = byId('skill-reset-folder');
  async function changeFolder(action) {
    chooseButton.disabled = resetButton.disabled = true;
    notice('');
    try {
      const library = await action();
      if (!library) return;
      byId('skill-search').value = '';
      showSkillLibrary(library);
    } finally {
      chooseButton.disabled = resetButton.disabled = false;
    }
  }
  renderIcon(byId('skill-folder'), 'folderPlus', 'Open shared folder', false);
  chooseButton.onclick = () => run(() => changeFolder(api.chooseSkillsFolder));
  resetButton.onclick = () => run(() => changeFolder(api.resetSkillsFolder));
  byId('skill-search').oninput = renderSkillLibrary;
  importButton.onclick = () => run(async () => {
    importButton.disabled = true;
    notice('');
    try {
      const name = await api.importSkill();
      if (!name) return;
      await renderSharedSkills();
      notice(name + ' is available to all accounts.');
    } finally { importButton.disabled = sharedSkillLibrary.available === false; }
  });
  byId('skill-folder').onclick = () => run(() => api.openSkillsFolder());
}

function showSettings(panel = 'accounts-panel') {
  settingsPanel(panel);
  byId('settings-feedback').textContent = '';
  renderSettings();
  if (!byId('preferences').open) byId('preferences').showModal();
}

function usageDetails(status) {
  const container = node('div', 'usage-details');
  container.append(displayLimits(status));
  const base = defaultBucket(status);
  for (const bucket of status?.buckets || []) {
    if (bucket === base || !bucket.windows.length) continue;
    const group = node('div', 'usage-group');
    group.append(node('h4', '', bucket.label));
    for (const limit of bucket.windows) group.append(limitRow(limit, limit.minutes));
    container.append(group);
  }
  if (status?.usageError) container.append(node('p', 'muted', status.usageError));
  if (status?.refreshedAt) {
    container.append(node('p', 'muted', 'Updated ' + new Date(status.refreshedAt).toLocaleTimeString()));
  }
  return container;
}

function accountSettingsRow(account) {
  const status = state.statuses[account.id];
  const pending = signingIn?.id === account.id ? signingIn : null;
  const signedIn = status?.state === 'signed-in';
  const activeDefault = (state.settings.defaultAccount || codexAccounts()[0]?.id) === account.id;
  const chooseDefault = button('Set as default', () => run(async () => {
    update(await api.saveSettings({ defaultAccount: account.id }));
    notice('Default account updated.');
  }));
  const signIn = button(signedIn ? 'Sign in again' : 'Sign in', () => run(() => signInAccount(account.id)), signedIn ? '' : 'primary');
  signIn.disabled = Boolean(signingIn) || !state.cli;
  const row = settingsProfileCard(account, ['Codex', pending ? '' : headline(status), activeDefault ? 'Default' : '']
    .filter(Boolean).join(' · '), pending ? null : signIn);
  if (status?.email) row.querySelector('.agent-profile-details').append(node('p', 'muted', status.email));
  const remove = button('Remove', () => run(async () => {
    const running = [...views.values()].some(view => view.accountId === account.id && !view.exited);
    if (!await confirmAction('Remove ' + account.name + '?',
      'This removes the profile from the workspace and signs it out. Its local saved conversations are retained.' +
      (running ? ' Its running Codex terminals will close.' : ''), 'Remove account')) return;
    const next = await api.removeAccount(account.id);
    accountLoginErrors.delete(account.id);
    for (const view of views.values()) if (view.accountId === account.id) disposeView(view);
    update(next);
    notice('Account removed.');
  }), 'danger');
  if (pending) {
    const panel = node('div', 'account-sign-in');
    const message = node('div', 'account-sign-in-message');
    message.setAttribute('role', 'status');
    message.append(node('strong', '', pending.ready ? 'Finish sign-in in your browser' : 'Preparing your sign-in link'),
      node('p', '', pending.browserError || (pending.ready ? 'Return here after you authorize Codex.' : 'Connecting to Codex.')));
    panel.append(message);
    if (pending.ready) {
      const group = node('div', 'sign-in-actions row');
      const browser = button('Open in browser', () => run(() => openAccountLogin(account.id)), 'primary');
      const copy = button('Copy sign-in link', () => run(async () => {
        await api.copyLogin(account.id);
        notice('Sign-in link copied.');
      }));
      const cancel = button('Cancel sign-in', () => run(async () => {
        await api.cancelLogin(account.id);
        notice('Sign-in canceled.');
      }));
      for (const control of [browser, copy, cancel]) control.dataset.accountAction = control.textContent;
      group.append(browser, copy, cancel);
      panel.append(group);
    }
    row.append(panel);
  } else if (signedIn) row.append(usageDetails(status));
  else if (state.cli) row.append(node('p', 'account-instructions', 'Connect this Codex profile in your browser to see its account limits.'));
  if (accountLoginErrors.has(account.id)) {
    const error = node('p', 'account-login-error', accountLoginErrors.get(account.id));
    error.setAttribute('role', 'alert');
    row.append(error);
  }
  row.append(profileManagement(account, remove, ...(activeDefault ? [] : [chooseDefault])));
  return row;
}

async function removeWorkspace(project) {
  const running = runningProjectView(project.id);
  const terminalWarning = (running && !running.exited) || shellDocks.get(project.id)?.views.size
    ? ' Its terminals will close.' : '';
  if (!await confirmAction('Remove ' + workspaceName(project) + '?',
    'The folder, files, and chats stay on disk.' + terminalWarning, 'Remove project')) return;
  const removed = await api.removeProject(project.id);
  for (const view of sessions.values()) if (view.projectId === project.id) disposeView(view);
  shellDocks.delete(project.id);
  expandedChats.delete(project.id);
  sidebarChats.delete(project.id);
  if (state.selectedProject === project.id) { showingHome = true; activate(null); }
  update(removed);
  if (showingHome) void run(() => refreshDashboard());
  notice('Project removed.');
}

function renderSettings() {
  const profiles = byId('account-settings');
  const focused = document.activeElement?.closest('[data-account-action]');
  const focusedId = focused?.closest('.account-detail')?.dataset.accountId;
  const action = focused?.dataset.accountAction;
  const expanded = new Set([...profiles.querySelectorAll('.account-management[open]')]
    .map(details => details.closest('.account-detail').dataset.accountId));
  profiles.replaceChildren();
  if (!state.cli) profiles.append(node('p', 'muted', 'Install Codex CLI to sign in and read account limits.'));
  if (!state.accounts.length) profiles.append(node('p', 'muted', 'Create a profile to sign in.'));
  for (const account of state.accounts) {
    const card = isCodexAccount(account) ? accountSettingsRow(account) : agentSettingsRow(account);
    card.querySelector('.account-management').open = expanded.has(account.id);
    profiles.append(card);
    if (focusedId === account.id) {
      const control = card.querySelector('[data-account-action="' + CSS.escape(action) + '"]:not(:disabled)') ||
        card.querySelector('.sign-in-actions button, [data-account-action="manage"]');
      control?.focus({ preventScroll: true });
    }
  }
  const refresh = byId('settings-refresh-limits');
  refresh.disabled = byId('refresh').disabled;
  refresh.textContent = refreshing ? 'Refreshing limits…' : 'Refresh limits';

  const projects = byId('project-settings');
  projects.replaceChildren();
  if (!state.projects.length) projects.append(node('p', 'muted', 'No project folders added.'));
  for (const project of state.projects) {
    const row = node('article', 'project-detail detail-heading');
    const labels = node('div');
    labels.append(node('h3', '', workspaceName(project)), node('p', '', project.folder));
    const actions = node('div', 'row');
    actions.append(iconButton('edit', 'Edit ' + workspaceName(project), () => showProjectEditor(project)),
      iconButton('close', 'Remove ' + workspaceName(project), () => run(() => removeWorkspace(project)), 'danger'));
    row.append(labels, actions);
    projects.append(row);
  }
}

async function signInAccount(id) {
  if (signingIn) return;
  accountLoginErrors.delete(id);
  signingIn = { id, ready: false, wasSignedOut: state.statuses[id]?.state === 'signed-out' };
  render();
  try {
    await api.login(id);
    if (signingIn?.id !== id) return;
    signingIn.ready = true;
    render();
    if (byId('preferences').open && !byId('accounts-panel').hidden) {
      const row = byId('account-settings').querySelector('[data-account-id="' + CSS.escape(id) + '"]');
      row?.querySelector('.account-sign-in')?.scrollIntoView({ block: 'nearest' });
    }
  } catch (error) {
    signingIn = null;
    accountLoginErrors.set(id, error.message.replace(/^Error invoking remote method 'account:login': Error: /, ''));
    render();
    return;
  }
  await openAccountLogin(id);
}

async function openAccountLogin(id) {
  try {
    await api.openLogin(id);
    if (signingIn?.id === id && signingIn.browserError) {
      delete signingIn.browserError;
      render();
    }
  } catch {
    if (signingIn?.id !== id) return;
    signingIn.browserError = 'Could not open the browser. Copy the link to continue.';
    render();
  }
}

async function refreshAccounts() {
  if (refreshing || !state) return;
  refreshing = true;
  render();
  try { update(await api.refreshAccounts()); }
  finally { refreshing = false; render(); }
}

async function checkRuntime() {
  updatingRuntime = true;
  try {
    render();
    notice('Checking for the stable release…');
    update(await api.updateRuntime());
    notice('Codex ' + state.cliVersion + ' is ready. New terminals will use this version.');
  } finally { updatingRuntime = false; render(); }
}

async function probeSandbox() {
  const id = live?.accountId || accountIdFor(state.selectedProject);
  if (!id) return;
  checkingSandbox = true;
  try {
    render();
    notice('Checking Windows sandbox…');
    const result = await api.checkSandbox(id);
    notice(result.ok ? 'Windows sandbox ran a read-only test successfully.' :
      'Sandbox test failed. ' + result.message, !result.ok);
  } finally { checkingSandbox = false; render(); }
}

let savedWorkspaceId;
let savedEntries = [];
let savedSelection;
let savedLoad;
let savedPreview;
let savedActionPending = false;
let savedResultsDirty = false;

function savedChatKey(chat) {
  return chat.account.id + ':' + chat.id;
}

function renderSavedResults() {
  if (activeChatMenu?.closest('#saved')) {
    savedResultsDirty = true;
    return;
  }
  savedResultsDirty = false;
  const workspace = projectFor(savedWorkspaceId);
  const list = byId('session-list');
  const query = byId('saved-search').value.trim().toLowerCase();
  const account = byId('saved-account').value;
  const scope = byId('saved-scope').value;
  const matches = savedEntries.filter(chat => (!account || account === chat.account.id) &&
    (scope === 'all' || Boolean(chat.archived) === (scope === 'archived')) &&
    chat.title.toLowerCase().includes(query));
  const focused = document.activeElement?.closest('.saved-entry');
  const focusedKey = focused?.querySelector('.saved-row')?.dataset.session;
  const focusClass = ['chat-more', 'chat-quick-pin'].find(name => document.activeElement?.classList.contains(name));
  const scroll = list.parentElement.scrollTop;
  list.replaceChildren();
  for (const [label, group] of [
    ['Pinned', matches.filter(chat => chat.pinned)],
    [scope === 'archived' ? 'Archived' : 'Recent', matches.filter(chat => !chat.pinned)]
  ]) {
    if (!group.length) continue;
    list.append(node('h3', 'saved-group', label));
    for (const chat of group) list.append(chatListRow(workspace, chat));
  }
  if (!matches.length && !savedLoad) {
    list.append(node('p', 'muted', query || account || savedEntries.length ? 'No matching chats.' : 'No saved chats yet.'));
  }
  list.parentElement.scrollTop = scroll;
  if (focusedKey) {
    const row = [...list.querySelectorAll('.saved-row')].find(item => item.dataset.session === focusedKey);
    (focusClass && row?.parentElement.querySelector('.' + focusClass) || row || byId('saved-search')).focus({ preventScroll: true });
  }
  const selected = matches.find(chat => savedChatKey(chat) === savedSelection);
  if (!selected) {
    savedSelection = undefined;
    savedPreview = undefined;
    byId('saved-preview').replaceChildren(node('p', 'muted', 'Select a chat to preview it.'));
  } else {
    const title = byId('saved-preview').querySelector('.saved-preview-title');
    if (title) title.textContent = selected.title;
  }
}

function flushSavedResults() {
  if (savedResultsDirty && byId('saved').open) renderSavedResults();
}

async function renderSavedSessions() {
  const workspaceId = savedWorkspaceId;
  const load = {};
  savedLoad = load;
  const active = () => savedLoad === load && byId('saved').open;
  const status = byId('saved-loading');
  const retry = byId('saved-reload');
  retry.hidden = true;
  status.textContent = savedEntries.length ? 'Checking for older chats…' : 'Loading chats…';
  try {
    if (!savedEntries.length) {
      savedEntries = sidebarChats.get(workspaceId) || [];
      renderSavedResults();
      if (!savedEntries.length) {
        try {
          const recent = await api.history(workspaceId);
          if (!active()) return;
          savedEntries = chatEntries(recent);
          renderSavedResults();
        } catch { /* Full history can still succeed. */ }
      }
    }
    if (!active()) return;
    const groups = await api.history(workspaceId, true);
    if (!active()) return;
    savedEntries = chatEntries(groups);
    status.textContent = '';
  } catch {
    if (!active()) return;
    status.textContent = 'Could not load the full history.';
    retry.hidden = false;
  } finally {
    if (active()) {
      savedLoad = undefined;
      renderSavedResults();
    }
  }
}

async function selectSavedChat(target) {
  if (savedActionPending) return;
  const { workspace, chat, archived } = target;
  const key = savedChatKey(chat);
  if (savedSelection === key) return;
  notice('');
  savedSelection = key;
  for (const row of byId('session-list').querySelectorAll('.saved-row')) {
    row.setAttribute('aria-pressed', String(row.dataset.session === key));
  }
  const preview = byId('saved-preview');
  const messages = node('div');
  savedPreview = messages;
  const active = () => savedPreview === messages && byId('saved').open;
  preview.replaceChildren(
    node('h3', 'saved-preview-title', chat.title),
    node('p', 'muted', chat.account.name + (archived ? ' · Archived' : '')),
    messages
  );
  if (!archived) {
    const actions = node('div', 'saved-preview-actions');
    const resume = button('Resume', () => run(() => openSavedChat(target)), 'primary');
    resume.id = 'saved-resume';
    const separate = button('Start separate chat', () => run(() => actOnChat(target, 'fork')));
    actions.append(resume, separate);
    preview.insertBefore(actions, messages);
    const destinations = codexAccounts().filter(account => account.id !== chat.account.id);
    if (destinations.length) {
      const label = node('label', 'muted', 'Continue with another account');
      label.htmlFor = 'saved-destination';
      const picker = node('select', 'continue-account');
      picker.id = label.htmlFor;
      picker.append(node('option', '', 'Choose an account'));
      picker.firstChild.value = '';
      for (const account of destinations) {
        const option = node('option', '', account.name);
        option.value = account.id;
        picker.append(option);
      }
      const handoff = node('div', 'saved-handoff');
      preview.insertBefore(handoff, messages);
      handoff.append(label, picker);
      const draft = node('div', 'saved-handoff');
      handoff.append(draft);
      picker.onchange = () => run(async () => {
        const destination = picker.value;
        draft.replaceChildren();
        if (!destination) return;
        const pending = node('p', 'muted', 'Preparing handoff…');
        draft.append(pending);
        let text;
        try {
          text = await api.chatAction(workspace.id, chat.account.id, chat.id, 'handoffDraft');
          if (!text) throw new Error('This chat has no recorded messages to carry over.');
        } catch (error) {
          if (active() && draft.firstChild === pending) {
            draft.replaceChildren(button('Retry preparing handoff', () => picker.onchange()));
            throw error;
          }
          return;
        }
        if (!active() || draft.firstChild !== pending) return;
        const editor = node('textarea');
        editor.maxLength = 64000;
        editor.value = text;
        editor.id = 'saved-handoff-text';
        const caption = node('label', 'muted', 'Context for the new chat');
        caption.htmlFor = editor.id;
        const submit = button('Continue with ' + accountFor(destination).name, () => run(async () => {
          if (savedActionPending || busy) return;
          if (!editor.value.trim()) throw new Error('Enter the context to carry over.');
          savedActionPending = true;
          try {
            if (await switchTerminal(workspace.id, destination, 'codex', chat.id, false, chat.account.id, editor.value)) {
              closeSavedSessionsAfterSwitch();
            }
          } finally { savedActionPending = false; }
        }), 'primary');
        submit.id = 'saved-continue';
        draft.replaceChildren(caption, editor, submit);
      });
    }
  }
  async function loadPreview() {
    messages.replaceChildren(node('p', 'muted', 'Loading messages…'));
    try {
      const content = await api.chatAction(workspace.id, chat.account.id, chat.id, 'preview');
      if (!active()) return;
      messages.replaceChildren();
      for (const { role, content: text } of content) {
        const message = node('div', 'saved-message');
        message.append(node('strong', '', role === 'user' ? 'You' : 'Codex'), node('p', '', text));
        messages.append(message);
      }
      if (!content.length) messages.append(node('p', 'muted', 'No recorded messages to preview.'));
    } catch {
      if (active()) messages.replaceChildren(node('p', 'muted', 'Could not load messages.'), button('Retry preview', loadPreview));
    }
  }
  await loadPreview();
}

function setupSavedSessions() {
  byId('saved-search').oninput = renderSavedResults;
  byId('saved-account').onchange = renderSavedResults;
  byId('saved-scope').onchange = renderSavedResults;
  byId('saved-reload').onclick = renderSavedSessions;
  byId('saved').addEventListener('close', () => {
    if (byId('saved').open) return;
    savedLoad = undefined;
    savedPreview = undefined;
    savedResultsDirty = false;
    savedEntries = [];
    byId('session-list').replaceChildren();
    byId('saved-preview').replaceChildren();
  });
  for (const control of [byId('saved-search'), byId('session-list')]) {
    control.addEventListener('keydown', event => {
      if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
      const rows = [...byId('session-list').querySelectorAll('.saved-row')];
      if (!rows.length) return;
      event.preventDefault();
      const current = rows.indexOf(document.activeElement);
      const next = current < 0 ? (event.key === 'ArrowDown' ? 0 : rows.length - 1) :
        Math.max(0, Math.min(rows.length - 1, current + (event.key === 'ArrowDown' ? 1 : -1)));
      rows[next].focus();
      rows[next].click();
    });
  }
}

async function savedSessions() {
  if (busy || byId('saved').open) return;
  const workspace = activeProject();
  if (showingHome || !workspace) return;
  savedWorkspaceId = workspace.id;
  savedEntries = [];
  savedSelection = undefined;
  savedPreview = undefined;
  byId('saved-project').textContent = workspaceName(workspace);
  byId('saved-search').value = '';
  byId('saved-scope').value = 'active';
  const picker = byId('saved-account');
  picker.replaceChildren(node('option', '', 'All accounts'));
  picker.firstChild.value = '';
  for (const account of codexAccounts()) {
    const option = node('option', '', account.name);
    option.value = account.id;
    picker.append(option);
  }
  byId('saved').showModal();
  notice('');
  await renderSavedSessions();
}

function cycleWorkspace(offset) {
  const all = [state.general, ...state.projects].filter(project => project && runningProjectView(project.id));
  if (busy || !all.length) return;
  const current = all.findIndex(project => project.id === live?.projectId);
  const index = current < 0 ? (offset < 0 ? all.length - 1 : 0) :
    (current + offset + all.length) % all.length;
  return focusRunningProject(all[index].id);
}

function selectTerminalInput(view) {
  if (!view) return;
  const output = view.terminal;
  output.clearSelection();
  if (view.exited) return;
  const buffer = output.buffer.active;
  const cursor = buffer.baseY + buffer.cursorY;
  const line = row => buffer.getLine(row);
  const content = row => line(row)?.translateToString(true) || '';
  const shell = view.kind === 'shell';
  const prompt = shell ? /^(?:PS [^>]*>|[^\s].*?[%$#]) / : /^\s*[›❯] /;
  const continuation = row => line(row)?.isWrapped || (!shell && /^ {2,}\S/.test(content(row)));
  let start = cursor;
  while (start > buffer.baseY && (line(start)?.isWrapped || (!prompt.test(content(start)) && continuation(start)))) start--;
  // Keep trailing blanks when locating a prompt with its cursor on empty input.
  const prefix = line(start)?.translateToString(false).match(prompt)?.[0];
  if (!prefix) return;
  let end = cursor;
  while (end + 1 < buffer.length && continuation(end + 1)) end++;
  let firstColumn = 0;
  let chars = 0;
  while (firstColumn < output.cols && chars < prefix.length) {
    const cell = line(start).getCell(firstColumn);
    chars += (cell.getChars() || ' ').length;
    firstColumn += Math.max(1, cell.getWidth());
  }
  let lastColumn = output.cols;
  while (lastColumn > 0) {
    const cell = line(end).getCell(lastColumn - 1);
    if (cell.getWidth() === 0 || cell.getChars().trimEnd()) break;
    lastColumn--;
  }
  const length = (end - start) * output.cols + lastColumn - firstColumn;
  if (length > 0) output.select(firstColumn, start, length);
}

function setupShortcutDispatch() {
  const keyView = () => activeShell()?.terminal.element?.contains(document.activeElement) ? activeShell() : live;
  const commands = {
    sidebar: () => byId('toggle-sidebar').click(), addProject, general: openGeneral, home: showHome,
    newChat: () => { if (!showingHome && !byId('new-session').disabled) byId('new-session').click(); },
    history: savedSessions, nextProject: () => cycleWorkspace(1), previousProject: () => cycleWorkspace(-1),
    settings: () => showSettings(), fullscreen: api.fullscreen,
    selectAll: () => selectTerminalInput(keyView()),
    copy: () => {
      const output = keyView()?.terminal;
      if (output?.hasSelection()) return api.copyTerminal(output.getSelection());
    },
    paste: async () => {
      const view = keyView();
      if (!view || view.exited) return;
      const text = await api.pasteTerminal();
      if (keyView() === view) view.terminal.paste(text);
    },
    interrupt: () => interruptTerminal(keyView())
  };
  document.addEventListener('keydown', event => {
    if (handleShortcutCapture(event) || document.querySelector('dialog[open]') || activeChatMenu) return;
    const chord = shortcutSpec.fromEvent(event);
    const inTerminal = Boolean(terminal?.element?.contains(event.target) || activeShell()?.terminal.element?.contains(event.target));
    let action = Object.entries(shortcutSpec.bindings(state.settings.shortcuts)).find(([, key]) => key === chord)?.[0];
    if (inTerminal && !action && chord === 'Ctrl+Shift+C') action = 'copy';
    if (action && shortcutSpec.actions[action][2] && !inTerminal) return;
    if (!action && !(inTerminal && chord === 'Ctrl+C')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (action && !event.repeat) void run(commands[action]);
  }, true);
}

function connect() {
  setupControlIcons();
  setupSidebarResize();
  setupChatActions();
  setupSavedSessions();
  setupSharedSkills();
  setupShellDock();
  setupAgentProfiles();
  setupAppUpdates();
  setupShortcutPreferences();
  setupShortcutDispatch();
  byId('toggle-projects').onclick = event => {
    const list = byId('projects');
    list.hidden = !list.hidden;
    event.currentTarget.setAttribute('aria-expanded', String(!list.hidden));
  };
  byId('home').onclick = showHome;
  byId('home-accounts').onclick = () => showSettings();
  byId('home-refresh').onclick = () => run(() => Promise.all([refreshAccounts(), refreshDashboard(true)]));
  byId('usage-period').onchange = event => { usageDays = Number(event.target.value); render(); };
  byId('usage-account').onchange = event => {
    dashboardAccount = event.target.value;
    render();
    void run(() => refreshDashboard());
  };
  byId('add-project').onclick = () => run(addProject);
  byId('settings').onclick = () => showSettings();
  byId('accounts').onclick = () => showSettings();
  byId('update-runtime').onclick = () => run(state.externalRuntime ? api.openCodexInstructions : checkRuntime);
  byId('check-sandbox').onclick = () => run(probeSandbox);
  byId('sandbox-mode').onchange = event => run(async () => {
    update(await api.saveSettings({ sandbox: event.target.value }));
    notice('Sandbox mode saved for new terminals.');
  });
  byId('refresh').onclick = () => run(refreshAccounts);
  byId('settings-refresh-limits').onclick = () => run(refreshAccounts);
  byId('history').onclick = () => run(savedSessions);
  byId('empty-action').onclick = () => run(() => emptyAction?.());
  byId('new-session').onclick = () => run(() => newProjectChat(activeProject()));
  byId('retry-terminal').onclick = () => run(() => switchTerminal(live.projectId, live.accountId, live.kind, live.threadId, false, live.sourceAccountId));
  byId('close-terminal').onclick = () => run(closeTerminal);
  byId('interrupt-terminal').onclick = () => run(() => interruptTerminal(live));
  byId('toggle-sidebar').onclick = () => run(async () => {
    update(await api.saveSettings({ sidebarCollapsed: !state.settings.sidebarCollapsed }));
  });
  byId('view-context').onclick = () => run(async () => {
    const view = live;
    if (!view?.handoff || view.exited) return;
    const context = await api.handoffContext(view.id);
    if (live !== view) return;
    byId('context-content').textContent = context;
    byId('context-dialog').showModal();
  });
  byId('handoff').onclick = () => run(async () => {
    await api.insertHandoff(live.id);
    terminal.focus();
  });
  byId('fullscreen').onclick = () => run(api.fullscreen);
  window.addEventListener('focus', () => { if (showingHome) void run(() => refreshDashboard()); });
  for (const tab of document.querySelectorAll('[data-panel]')) tab.onclick = () => settingsPanel(tab.dataset.panel);
  for (const control of document.querySelectorAll('[data-dismiss]')) control.onclick = () => byId(control.dataset.dismiss).close();
  byId('rename-form').onsubmit = event => {
    event.preventDefault();
    api.renameAccount(renameId, byId('rename-input').value).then(next => {
      byId('rename').close();
      update(next);
    }).catch(error => { byId('rename-feedback').textContent = error.message; });
  };
  byId('appearance').onchange = event => run(async () => update(await api.saveSettings({ appearance: event.target.value })));
  byId('usage-mode').onchange = event => run(async () => update(await api.saveSettings({ usage: event.target.value })));
  byId('font-size').onchange = event => run(async () => update(await api.saveSettings({ fontSize: event.target.valueAsNumber })));
  const lastUsagePoll = new Map();
  function refreshActiveUsage() {
    if (document.hidden || !state || refreshing) return;
    const active = new Set([...sessions.values()].filter(view => !view.exited && isCodexAccount(accountFor(view.accountId))).map(view => view.accountId));
    const now = Date.now();
    for (const id of active) {
      const last = Math.max(lastUsagePoll.get(id) || 0, state.statuses[id]?.refreshedAt || 0);
      if (now - last < 60000) continue;
      lastUsagePoll.set(id, now);
      void api.refreshAccounts(id).catch(() => {});
    }
  }
  setInterval(refreshActiveUsage, 60000);
  document.addEventListener('visibilitychange', refreshActiveUsage);
  window.addEventListener('focus', refreshActiveUsage);
  api.onAccountStatus(status => {
    if (!state || !accountFor(status.id)) return;
    state.statuses[status.id] = status;
    render();
  });
  api.onFullscreen(fullscreen => {
    renderIcon(byId('fullscreen'), fullscreen ? 'shrink' : 'expand', fullscreen ? 'Exit full screen' : 'Full screen');
  });
  api.onLogin(result => {
    const firstSignIn = signingIn?.id === result.id && signingIn.wasSignedOut;
    if (signingIn?.id === result.id) signingIn = null;
    if (result.error) accountLoginErrors.set(result.id, result.error);
    else accountLoginErrors.delete(result.id);
    render();
    if (result.error && !byId('preferences').open) notice(result.error, true);
    if (result.success) {
      if (firstSignIn && live?.accountId === result.id && !busy) {
        void run(() => switchTerminal(live.projectId, result.id, 'codex', null, true));
      }
      tokenReports.delete(result.id);
      if (showingHome) void run(() => refreshDashboard(true));
      notice('Signed in. Account limits are refreshing.');
    }
  });
  api.onData(({ id, data }) => {
    const opening = pending?.id === id ? pending : shellPending?.id === id ? shellPending : null;
    if (opening) opening.data.push(data);
    else sessions.get(id)?.terminal.write(data);
  });
  api.onTerminalClosed(({ id }) => { disposeView(sessions.get(id)); render(); });
  api.onExit(({ id, exitCode }) => {
    const opening = pending?.id === id ? pending : shellPending?.id === id ? shellPending : null;
    if (opening) {
      opening.exited = true;
      opening.data.push('\r\n[Terminal exited with code ' + exitCode + ']\r\n');
      return;
    }
    const view = sessions.get(id);
    if (!view) return;
    view.exited = true;
    view.terminal.write('\r\n[Terminal exited with code ' + exitCode + ']\r\n');
    render();
  });
  new ResizeObserver(fitTerminal).observe(host);
}

void run(async () => {
  state = await api.bootstrap();
  byId('windows-sandbox').hidden = state.platform === 'darwin';
  connect();
  const running = await api.listTerminals();
  for (const { backlog, ...entry } of running) createView(entry).terminal.write(backlog);
  render();
  await Promise.all([refreshAccounts(), refreshDashboard()]);
});

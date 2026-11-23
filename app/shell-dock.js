'use strict';

const shellDocks = new Map();
let shellPending;
let shellTabSignature = '';

function dockTerminal(view) {
  return view.kind === 'shell';
}

function shellDock(projectId) {
  if (!shellDocks.has(projectId)) shellDocks.set(projectId, { open: false, active: null, views: new Map(), next: 1 });
  return shellDocks.get(projectId);
}

function addShellView(view) {
  const dock = shellDock(view.projectId);
  if (!view.label) view.label = (state.platform === 'darwin' ? 'zsh ' : 'PowerShell ') + dock.next++;
  dock.views.set(view.id, view);
  dock.active = view;
}

function removeShellView(view) {
  const dock = shellDock(view.projectId);
  dock.views.delete(view.id);
  if (dock.active === view) dock.active = [...dock.views.values()].at(-1);
  if (!dock.active) dock.open = false;
}

function activeShell() {
  const dock = shellDocks.get(activeProject()?.id);
  return !showingHome && dock?.open ? dock.active : null;
}

function fitShell() {
  const view = activeShell();
  const container = byId('shell-mount');
  if (view && container.clientWidth && container.clientHeight) view.fit.fit();
}

function renderShellDock() {
  const dock = shellDocks.get(activeProject()?.id);
  const visible = !showingHome && Boolean(dock?.open && dock.active);
  const toggle = byId('shell');
  byId('shell-dock').hidden = !visible;
  toggle.setAttribute('aria-expanded', String(visible));
  toggle.setAttribute('aria-label', visible ? 'Hide terminal panel' : 'Show terminal panel');
  toggle.title = visible ? 'Hide terminal panel' : 'Show terminal panel';
  for (const entry of shellDocks.values()) {
    for (const view of entry.views.values()) view.mount.hidden = !visible || dock.active !== view;
  }
  if (!visible) return;
  byId('shell-new').disabled = Boolean(shellPending) || busy;
  byId('shell-close').disabled = Boolean(shellPending) || busy;
  const tabs = byId('shell-tabs');
  const signature = JSON.stringify([dock.active.id, ...[...dock.views.values()].map(view => [view.id, Boolean(view.exited)])]);
  if (signature === shellTabSignature) return;
  shellTabSignature = signature;
  tabs.replaceChildren(...[...dock.views.values()].map(view => {
    const tab = button(view.label + (view.exited ? ' · Exited' : ''), () => {
      dock.active = view;
      renderShellDock();
      focusShell(view);
    }, 'shell-tab');
    tab.setAttribute('aria-pressed', String(dock.active === view));
    return tab;
  }));
  requestAnimationFrame(fitShell);
}

function focusShell(view) {
  requestAnimationFrame(() => {
    fitShell();
    if (activeShell() === view) view.terminal.focus();
  });
}

async function newShell(projectId) {
  if (shellPending || busy) throw new Error('Wait for the current terminal to finish opening.');
  const id = crypto.randomUUID();
  const buffer = { id, data: [], exited: false };
  shellPending = buffer;
  renderShellDock();
  try {
    const opened = await api.openTerminal({ id, projectId, kind: 'shell', cols: 100, rows: 14 });
    const view = createView({ id: opened.id, projectId, kind: 'shell', exited: buffer.exited });
    for (const text of buffer.data) view.terminal.write(text);
    shellDock(projectId).open = true;
    focusShell(view);
  } finally {
    shellPending = null;
    renderShellDock();
  }
}

function hideShell() {
  const dock = shellDocks.get(activeProject()?.id);
  if (!dock) return;
  dock.open = false;
  renderShellDock();
  byId('shell').focus();
}

async function toggleShell() {
  const project = activeProject();
  if (!project || showingHome || shellPending || busy) return;
  const dock = shellDock(project.id);
  if (dock.open) return hideShell();
  if (!dock.active) return newShell(project.id);
  dock.open = true;
  renderShellDock();
  focusShell(dock.active);
}

async function closeShell() {
  const view = activeShell();
  if (!view) return;
  if (!view.exited && !await confirmAction('Terminate ' + view.label + '?', 'Any commands running in this terminal will stop.', 'Terminate terminal')) return;
  if (!view.exited) await api.closeTerminal(view.id);
  disposeView(view);
  renderShellDock();
  if (activeShell()) focusShell(activeShell());
  else byId('shell').focus();
}

function setupShellDock() {
  byId('shell').onclick = () => run(toggleShell);
  byId('shell-new').onclick = () => run(() => newShell(activeProject().id));
  byId('shell-close').onclick = () => run(closeShell);
  byId('shell-hide').onclick = hideShell;
  new ResizeObserver(fitShell).observe(byId('shell-mount'));

}

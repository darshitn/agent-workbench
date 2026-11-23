'use strict';

function profilePreset(account) {
  return isCodexAccount(account) ? agentCatalog.codex : agentCatalog[account?.provider] || agentCatalog.custom;
}

function agentProfileIcon(preset) {
  const mark = node('span', 'agent-mark');
  mark.setAttribute('aria-hidden', 'true');
  if (!preset.icon) {
    renderIcon(mark, 'shell', '', false);
    return mark;
  }
  const logo = node('img');
  logo.alt = '';
  logo.draggable = false;
  logo.src = 'agent-icons/' + preset.icon + '.svg';
  mark.append(logo);
  return mark;
}

async function openAgentProfile(account) {
  if (!account || busy) return;
  let project = activeProject();
  if (!project) {
    const general = await api.openGeneral();
    update(general.state);
    project = projectFor(general.id);
  }
  if (live?.accountId === account.id && !live.exited) {
    focusTerminal();
  } else {
    const previous = agentViews.get(agentViewKey(project.id, account.id));
    if (previous && !previous.exited) {
      await focusProject(project.id, await api.selectAgent(project.id, account.id));
    } else if (!await switchTerminal(project.id, account.id, 'agent', null, true)) return;
  }
  if (byId('preferences').open) {
    byId('preferences').close();
    focusTerminal();
  }
}

function settingsProfileCard(account, status, action) {
  const preset = profilePreset(account);
  const row = node('article', 'account-detail');
  row.dataset.accountId = account.id;
  const heading = node('div', 'account-card-heading');
  const title = node('div', 'agent-profile-heading');
  const labels = node('div', 'agent-profile-details');
  labels.append(node('h4', '', account.name), node('p', 'muted', status));
  title.append(agentProfileIcon(preset), labels);
  heading.append(title);
  if (action) {
    action.dataset.accountAction = 'primary';
    heading.append(action);
  }
  row.append(heading);
  return row;
}

function profileManagement(account, remove, ...controls) {
  const details = node('details', 'account-management');
  const summary = node('summary', '', 'Manage profile');
  summary.dataset.accountAction = 'manage';
  const actions = node('div', 'row account-management-actions');
  const rename = button('Rename', () => {
    renameId = account.id;
    byId('rename-input').value = account.name;
    byId('rename-feedback').textContent = '';
    byId('rename').showModal();
  });
  actions.append(...controls, rename, remove);
  for (const control of actions.children) control.dataset.accountAction = control.textContent;
  details.append(summary, actions);
  return details;
}

function agentSettingsRow(account) {
  const preset = profilePreset(account);
  const row = settingsProfileCard(account, preset.name + ' · Terminal sign-in',
    button('Open terminal', () => run(() => openAgentProfile(account)), 'primary'));
  const setup = node('div', 'account-instructions');
  setup.append(node('p', '', preset.signIn + '.'));
  if (preset.usageCommand) {
    const tip = node('p', '');
    tip.append('To view limits in the terminal, run ', node('code', '', preset.usageCommand), '.');
    setup.append(tip);
  }
  if (preset.guide) setup.append(button('Setup guide', () => run(() => api.agentGuide(account.provider)), 'compact'));
  row.append(setup);
  if (hasAgentUsage(account)) {
    const usage = node('div', 'account-usage');
    const source = node('p', 'muted', account.usageFile
      ? 'Usage file · ' + account.usageFile.split(/[\\/]/).pop() : 'Usage from Hermes');
    if (account.usageFile) source.title = account.usageFile;
    usage.append(source, displayLimits(state.statuses[account.id], true));
    row.append(usage);
  }
  const usageActions = [button(account.usageFile ? 'Change usage file' : 'Link usage file',
    () => run(async () => update(await api.linkAgentUsage(account.id))))];
  if (account.usageFile) usageActions.push(button('Unlink usage file',
    () => run(async () => update(await api.linkAgentUsage(account.id, true)))));
  const remove = button('Remove', () => run(async () => {
    if (!await confirmAction('Remove ' + account.name + '?',
      'This closes its Workbench terminals and removes the profile. The CLI’s saved sign-in and files are kept.', 'Remove profile')) return;
    const next = await api.removeAccount(account.id);
    for (const view of agentViews.values()) if (view.accountId === account.id) disposeView(view);
    update(next);
    notice('Agent profile removed.');
  }), 'danger');
  row.append(profileManagement(account, remove, ...usageActions));
  return row;
}

function orderedProfiles() {
  const accounts = new Map(state.accounts.map(account => [account.id, account]));
  return state.profileOrder?.map(id => accounts.get(id)).filter(Boolean) || state.accounts;
}

function setupProfileRail(rail) {
  rail.closest('.profile-region').addEventListener('wheel', event => {
    if (!event.cancelable || event.ctrlKey || event.shiftKey) return;
    const mode = event.deltaMode;
    if (Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
    const start = rail.scrollLeft;
    const unit = mode === WheelEvent.DOM_DELTA_PAGE ? rail.clientWidth
      : mode === WheelEvent.DOM_DELTA_LINE ? parseFloat(getComputedStyle(rail).lineHeight) || 16 : 1;
    rail.scrollLeft = start + event.deltaY * unit;
    if (rail.scrollLeft !== start) event.preventDefault();
  }, { passive: false });
}

let draggedProfile = null;
let profileMovePending = false;

function setupProfileReordering(rail) {
  let target;
  function markTarget(card, after) {
    target?.classList.remove('drop-before', 'drop-after');
    target = card;
    target?.classList.add(after ? 'drop-after' : 'drop-before');
  }
  function finishDrag() {
    markTarget(null);
    draggedProfile = null;
    rail.classList.remove('reordering');
    renderProfiles();
  }
  async function move(id, other, after) {
    if (profileMovePending) return;
    profileMovePending = true;
    try {
      update(await api.moveProfile(id, other, after));
      const card = rail.querySelector('[data-account-id="' + CSS.escape(id) + '"]');
      card?.focus({ preventScroll: true });
      card?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      byId('profile-order-status').textContent = accountFor(id).name + ' moved to position ' + (state.profileOrder.indexOf(id) + 1) + '.';
    } finally { profileMovePending = false; }
  }
  rail.addEventListener('dragstart', event => {
    const card = event.target.closest('.profile-card');
    if (!card?.draggable || busy || profileMovePending) return event.preventDefault();
    draggedProfile = card.dataset.accountId;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', card.getAttribute('aria-label'));
    rail.classList.add('reordering');
  });
  rail.addEventListener('dragover', event => {
    if (!draggedProfile) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const bounds = rail.getBoundingClientRect();
    if (event.clientX < bounds.left + 34) rail.scrollLeft -= 14;
    if (event.clientX > bounds.right - 34) rail.scrollLeft += 14;
    const card = document.elementFromPoint(event.clientX, event.clientY)?.closest('.profile-card');
    if (!card || !rail.contains(card) || card.dataset.accountId === draggedProfile) return markTarget(null);
    const rect = card.getBoundingClientRect();
    markTarget(card, event.clientX >= rect.left + rect.width / 2);
  });
  rail.addEventListener('dragleave', event => {
    if (!rail.contains(event.relatedTarget)) markTarget(null);
  });
  rail.addEventListener('drop', event => {
    if (!draggedProfile) return;
    event.preventDefault();
    const id = draggedProfile;
    const other = target?.dataset.accountId;
    const after = target?.classList.contains('drop-after');
    finishDrag();
    if (other && other !== id) void run(() => move(id, other, after));
  });
  rail.addEventListener('dragend', () => { if (draggedProfile) finishDrag(); });
  rail.addEventListener('keydown', event => {
    if (!event.altKey || event.ctrlKey || event.shiftKey || event.metaKey || busy ||
        !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    const card = event.target.closest('[data-account-id]');
    if (!card) return;
    event.preventDefault();
    event.stopPropagation();
    const after = event.key === 'ArrowRight';
    const adjacent = after ? card.nextElementSibling : card.previousElementSibling;
    if (adjacent) void run(() => move(card.dataset.accountId, adjacent.dataset.accountId, after));
  });
}

function setupAgentProfiles() {
  setupProfileRail(byId('profiles'));
  setupProfileRail(byId('home-profiles'));
  setupProfileReordering(byId('profiles'));

  const form = byId('add-account');
  const name = byId('account-name');
  const command = byId('agent-command');
  const options = byId('agent-command-options');
  const guide = byId('agent-setup-guide');
  const args = byId('agent-args');
  command.addEventListener('invalid', () => { options.open = true; });
  const buttons = new Map();
  let provider = 'codex';
  function select(type, suggest) {
    provider = type;
    const preset = agentCatalog[type];
    for (const [id, control] of buttons) control.setAttribute('aria-pressed', String(id === type));
    const count = state?.accounts.filter(account => (account.provider || 'codex') === type).length || 0;
    const suggested = preset.name + (type === 'codex' || count ? ' ' + (count + 1) : '');
    name.placeholder = suggested;
    if (suggest) name.value = suggested;
    command.value = '';
    args.value = '';
    options.hidden = type === 'codex';
    options.open = type === 'custom';
    byId('agent-options-label').textContent = type === 'custom' ? 'Command and arguments' : 'Advanced launch options';
    command.required = type === 'custom';
    command.placeholder = preset.command || 'Command on PATH or full executable path';
    guide.hidden = !preset.guide;
    byId('agent-preset-notice').textContent = preset.signIn + (type === 'codex' ? '.' :
      '. Install the CLI separately. Workbench opens its own terminal.');
  }
  for (const [id, preset] of Object.entries(agentCatalog)) {
    const control = button('', () => select(id, true), 'agent-preset');
    control.append(agentProfileIcon(preset), node('span', '', preset.name));
    buttons.set(id, control);
    byId('agent-presets').append(control);
  }
  select('codex', false);
  byId('agent-create').addEventListener('toggle', event => {
    if (event.currentTarget.open && !name.value) name.value = name.placeholder;
  });
  guide.onclick = () => run(() => api.agentGuide(provider));
  form.onsubmit = event => {
    event.preventDefault();
    void run(async () => {
      const submit = form.querySelector('[type="submit"]');
      if (submit.disabled) return;
      submit.disabled = true;
      const type = provider;
      try {
        const result = await api.addAccount({
          provider: type, name: name.value.trim() || name.placeholder,
          command: command.value.trim() || (args.value.trim() ? agentCatalog[type].command : undefined),
          args: args.value.split(/\r?\n/).filter(line => line.trim())
        });
        update(result.state);
        select('codex', false);
        name.value = '';
        byId('agent-create').open = false;
        if (type === 'codex') {
          await api.refreshAccounts(result.id);
          notice('Codex profile created. Select Sign in to connect it.');
        } else {
          notice('Agent profile added. Open its terminal to get started.');
          if (hasNativeAgentUsage(accountFor(result.id))) await api.refreshAccounts(result.id);
        }
      } finally { submit.disabled = false; }
    });
  };
}

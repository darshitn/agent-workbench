'use strict';

const expandedChats = new Set();
const sidebarChats = new Map();
const pendingChatLists = new Map();
let activeChatMenu;
let chatRenameTarget;
let editingProject;
let deleteChatTarget;

function workspaceName(workspace) {
  return workspace.general ? 'General' : workspace.name || folderName(workspace.folder);
}

function chatEntries(groups) {
  return groups.flatMap(group => group.sessions.map(entry => ({ ...entry, account: group.account })))
    .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.updated - a.updated);
}

function refreshSidebarChats(projectId) {
  if (pendingChatLists.has(projectId)) return pendingChatLists.get(projectId);
  const task = (async () => {
    const entries = chatEntries(await api.history(projectId));
    if (JSON.stringify(entries) === JSON.stringify(sidebarChats.get(projectId))) return;
    sidebarChats.set(projectId, entries);
    if (!activeChatMenu) renderProjects();
  })().finally(() => pendingChatLists.delete(projectId));
  pendingChatLists.set(projectId, task);
  return task;
}

function expandChats(projectId) {
  expandedChats.add(projectId);
  void run(() => refreshSidebarChats(projectId));
}

function workspaceSidebarRow(workspace) {
  const group = node('div', 'workspace-group');
  group.dataset.workspaceId = workspace.id;
  const bar = node('div', 'workspace-sidebar-row');
  const expanded = expandedChats.has(workspace.id);
  const toggle = button('', () => {
    if (expandedChats.has(workspace.id)) expandedChats.delete(workspace.id);
    else expandChats(workspace.id);
    renderProjects();
  });
  const row = button('', () => run(() => openProject(workspace.id)));
  row.className = 'project';
  toggle.className = 'project-disclosure';
  toggle.setAttribute('aria-label', (expanded ? 'Collapse' : 'Expand') + ' chats in ' + workspaceName(workspace));
  toggle.setAttribute('aria-expanded', String(expanded));
  toggle.setAttribute('aria-controls', 'chats-' + workspace.id);
  const folder = node('span', 'folder-icon');
  folder.setAttribute('aria-hidden', 'true');
  toggle.append(folder);
  bar.append(toggle);
  row.title = workspace.general ? 'General' : workspace.folder;
  row.setAttribute('aria-current', String(!showingHome && state.selectedProject === workspace.id));
  const heading = node('strong', 'project-row-title');
  heading.append(node('span', 'project-item-name', workspaceName(workspace)));
  if (viewForProject(workspace.id) && !viewForProject(workspace.id).exited) {
    row.setAttribute('aria-label', workspaceName(workspace) + ', terminal running');
  }
  row.append(heading);
  bar.append(row);
  const actions = node('div', 'workspace-quick-actions');
  const menu = iconButton('more', 'More actions for ' + workspaceName(workspace),
    event => showProjectMenu(workspace, menu, event), 'project-more');
  menu.setAttribute('aria-haspopup', 'menu');
  actions.append(menu);
  bar.addEventListener('contextmenu', event => {
    event.preventDefault();
    showProjectMenu(workspace, menu, event);
  });
  const compose = iconButton('compose', 'New chat in ' + workspaceName(workspace),
    () => run(() => newProjectChat(workspace)), 'project-compose');
  compose.disabled = busy || !state.cli || !accountIdFor(workspace.id);
  actions.append(compose);
  bar.append(actions);
  group.append(bar);
  const list = node('div', 'sidebar-chat-list');
  list.id = 'chats-' + workspace.id;
  list.hidden = !expanded;
  if (expanded) {
    const entries = sidebarChats.get(workspace.id);
    if (!entries?.length) list.append(node('p', 'muted', entries ? 'No saved chats' : 'Loading chats…'));
    for (const chat of entries || []) list.append(chatListRow(workspace, chat, true));
  }
  group.append(list);
  return group;
}

function chatListRow(workspace, chat, compact = false) {
  const archived = chat.archived === true;
  const row = node('div', compact ? 'chat-row sidebar-chat' : 'chat-row saved-entry');
  const target = { workspace, chat, archived };
  const open = button('', () => compact ? run(() => openSavedChat(target)) : selectSavedChat(target),
    compact ? 'chat-name' : 'saved-row');
  open.title = chat.title + ' · ' + chat.account.name;
  const suffix = [chat.pinned && 'Pinned', chat.unread && 'Unread'].filter(Boolean).join(', ');
  open.setAttribute('aria-label', chat.title + (suffix ? ' · ' + suffix : ''));
  open.append(node('span', compact ? 'chat-label' : '', chat.title));
  if (compact && chat.unread) open.append(node('span', 'chat-unread'));
  if (!compact) open.append(node('span', 'saved-chat-detail', [chat.account.name, archived && 'Previously archived',
    chat.unread && 'Unread', new Date(chat.updated).toLocaleString()].filter(Boolean).join(' · ')));
  if (!compact) {
    open.dataset.session = savedChatKey(chat);
    open.setAttribute('aria-pressed', String(open.dataset.session === savedSelection));
    open.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || archived) return;
      event.preventDefault();
      void run(() => openSavedChat(target));
    });
  }
  const actions = node('div', 'chat-quick-actions');
  if (!archived) {
    const pin = iconButton('pin', chat.pinned ? 'Unpin chat' : 'Pin chat', () => run(() => actOnChat(target, 'pin')), 'chat-quick-pin');
    pin.setAttribute('aria-pressed', String(Boolean(chat.pinned)));
    actions.append(pin);
  }
  const more = iconButton('more', 'More actions for ' + chat.title,
    event => showChatMenu(target, more, event), 'chat-more');
  more.setAttribute('aria-haspopup', 'menu');
  actions.append(more);
  row.append(open, actions);
  row.addEventListener('contextmenu', event => {
    event.preventDefault();
    showChatMenu(target, more, event);
  });
  return row;
}

async function openSavedChat({ workspace, chat }) {
  if (!state.cli) throw new Error('The Codex CLI is unavailable.');
  if (await switchTerminal(workspace.id, chat.account.id, 'codex', chat.id)) {
    closeSavedSessionsAfterSwitch();
    await refreshSidebarChats(workspace.id);
  }
}

function closeSavedSessionsAfterSwitch() {
  if (!byId('saved').open) return;
  byId('saved').close();
  focusTerminal();
}

function showDeleteChat(target) {
  const dialog = byId('delete-chat');
  if (dialog.open || byId('confirm').open) return;
  const { workspace, chat, archived } = target;
  const view = [...sessions.values()].find(entry => !entry.exited && entry.projectId === workspace.id &&
    entry.accountId === chat.account.id && entry.threadId === chat.id) || views.get(workspace.id);
  const running = !archived && view && !view.exited && view.accountId === chat.account.id;
  deleteChatTarget = { workspace, chat, terminalId: running ? view.id : undefined };
  byId('delete-chat-title').textContent = 'Delete “' + chat.title + '”?';
  byId('delete-chat-message').textContent = 'This permanently removes the chat from ' + chat.account.name + '.' +
    (running ? ' This will also close the account’s terminal in ' + workspaceName(workspace) + '.' : '');
  byId('delete-chat-feedback').textContent = '';
  byId('delete-chat-feedback').classList.remove('error');
  dialog.showModal();
}

async function submitChatDeletion(event) {
  event.preventDefault();
  const dialog = byId('delete-chat');
  const submit = byId('delete-chat-submit');
  if (submit.disabled || !deleteChatTarget) return;
  const cancel = byId('delete-chat-cancel');
  const feedback = byId('delete-chat-feedback');
  const { workspace, chat, terminalId } = deleteChatTarget;
  submit.disabled = cancel.disabled = true;
  feedback.classList.remove('error');
  feedback.textContent = 'Deleting chat…';
  try {
    await api.chatAction(workspace.id, chat.account.id, chat.id, 'delete', terminalId);
  } catch (error) {
    feedback.textContent = String(error.message).replace(/^Error invoking remote method '[^']+': Error: /, '');
    feedback.classList.add('error');
    return;
  } finally {
    submit.disabled = cancel.disabled = false;
  }
  dialog.close();
  await pendingChatLists.get(workspace.id)?.catch(() => {});
  const entries = sidebarChats.get(workspace.id) || [];
  sidebarChats.set(workspace.id, entries.filter(entry => entry.id !== chat.id || entry.account.id !== chat.account.id));
  renderProjects();
  if (byId('saved').open) await renderSavedSessions();
  notice('Chat deleted.');
}

async function actOnChat(target, action, value) {
  const { workspace, chat } = target;
  if (action === 'fork') {
    if (!state.cli || busy) return;
    const accepted = await confirmAction('Start a separate chat?', 'The new chat shares this project’s files. ' +
      'Opening it replaces any running terminal for this project.', 'Start separate chat');
    if (!accepted) return;
    const result = await api.chatAction(workspace.id, chat.account.id, chat.id, action, value);
    if (!result?.threadId) throw new Error('Codex did not return the new conversation.');
    try {
      if (await switchTerminal(workspace.id, chat.account.id, 'codex', result.threadId, true)) closeSavedSessionsAfterSwitch();
    } catch (error) {
      if (byId('saved').open) await renderSavedSessions();
      throw new Error('The separate chat was created. Open it from history. ' + error.message);
    }
  } else {
    await api.chatAction(workspace.id, chat.account.id, chat.id, action, value);
  }
  if (action !== 'copyId' && action !== 'copyTitle') {
    await pendingChatLists.get(workspace.id)?.catch(() => {});
    await refreshSidebarChats(workspace.id);
    if (byId('saved').open) await renderSavedSessions();
  } else notice(action === 'copyId' ? 'Session ID copied.' : 'Chat title copied.');
}

function dismissChatMenu(restoreFocus = false) {
  const menu = byId('chat-menu');
  if (!activeChatMenu) return;
  const trigger = activeChatMenu;
  activeChatMenu = null;
  menu.hidePopover();
  menu.hidden = true;
  document.body.append(menu);
  trigger.setAttribute('aria-expanded', 'false');
  if (restoreFocus && trigger.isConnected) {
    const owner = trigger.closest('.workspace-sidebar-row, .chat-row');
    const focusTarget = trigger.getClientRects().length ? trigger : owner?.querySelector('.project, .chat-name, .saved-row');
    focusTarget?.focus({ preventScroll: true });
  }
  if (trigger.closest('#saved')) queueMicrotask(flushSavedResults);
}

function openRowMenu(trigger, event, items) {
  dismissChatMenu();
  const menu = byId('chat-menu');
  const parent = trigger.closest('dialog') || document.body;
  parent.append(menu);
  menu.replaceChildren();
  activeChatMenu = trigger;
  trigger.setAttribute('aria-expanded', 'true');
  for (const entry of items) {
    if (!entry) {
      menu.append(node('hr'));
      continue;
    }
    const [label, icon, runAction, danger] = entry;
    const item = button('', () => {
      dismissChatMenu(true);
      void run(runAction);
    }, danger ? 'danger' : '');
    renderIcon(item, icon, label, false);
    item.setAttribute('role', 'menuitem');
    menu.append(item);
  }
  const anchor = trigger.getClientRects().length ? trigger : trigger.closest('.workspace-sidebar-row, .chat-row') || trigger;
  const bounds = anchor.getBoundingClientRect();
  const pointer = event?.type === 'contextmenu' && (event.clientX || event.clientY);
  // Paint above the dialog so its blur and scroll container cannot offset the menu.
  menu.style.left = '8px';
  menu.style.top = '8px';
  menu.hidden = false;
  menu.showPopover();
  const { width, height } = menu.getBoundingClientRect();
  const x = pointer ? event.clientX : bounds.right - width;
  const below = (pointer ? event.clientY : bounds.bottom) + 4;
  const above = (pointer ? event.clientY : bounds.top) - height - 4;
  const y = below + height <= innerHeight - 8 || above < 8 ? below : above;
  menu.style.left = Math.max(8, Math.min(x, innerWidth - width - 8)) + 'px';
  menu.style.top = Math.max(8, Math.min(y, innerHeight - height - 8)) + 'px';
  menu.scrollTop = 0;
  menu.firstElementChild?.focus({ preventScroll: true });
}

function showChatMenu(target, trigger, event) {
  const { chat, archived } = target;
  const action = (label, icon, id, danger) => [label, icon, () => actOnChat(target, id), danger];
  const items = [];
  if (!archived) {
    items.push(['Rename', 'edit', () => {
      chatRenameTarget = target;
      byId('chat-name-input').value = chat.title;
      byId('chat-rename-feedback').textContent = '';
      byId('chat-rename').showModal();
    }], action(chat.pinned ? 'Unpin' : 'Pin', 'pin', 'pin'),
    action(chat.unread ? 'Mark as read' : 'Mark as unread', 'eye', 'unread'),
    action('Start a separate chat from here', 'fork', 'fork'), null);
  }
  items.push(action('Copy title', 'copy', 'copyTitle'), action('Copy session ID', 'copy', 'copyId'), null,
    ['Permanently delete', 'trash', () => showDeleteChat(target), true]);
  openRowMenu(trigger, event, items);
}

function showProjectMenu(workspace, trigger, event) {
  if (busy) return;
  const open = ['Open workspace', 'shell', () => openProject(workspace.id)];
  const compose = ['New chat', 'compose', () => newProjectChat(workspace)];
  if (workspace.general) {
    openRowMenu(trigger, event, [open, compose]);
    return;
  }
  openRowMenu(trigger, event, [
    [workspace.pinned ? 'Unpin' : 'Pin', 'pin', async () => update(await api.updateProject(workspace.id, { pinned: !workspace.pinned }))],
    ['Edit', 'edit', () => showProjectEditor(workspace)],
    ['Section', 'section', () => showProjectEditor(workspace, true)],
    null,
    open,
    compose,
    null,
    ['Remove project', 'close', () => removeWorkspace(workspace), true]
  ]);
}

function showProjectEditor(workspace, section = false) {
  editingProject = workspace.id;
  const name = byId('project-edit-name');
  const group = byId('project-edit-section');
  name.value = workspaceName(workspace);
  group.value = workspace.section || '';
  byId('project-edit-path').textContent = workspace.folder;
  byId('project-edit-feedback').textContent = '';
  const sections = [...new Set(state.projects.map(project => project.section).filter(Boolean))];
  byId('project-sections').replaceChildren(...sections.map(section => {
    const option = node('option');
    option.value = section;
    return option;
  }));
  byId('project-edit').showModal();
  (section ? group : name).focus();
}

function setupChatActions() {
  const menu = byId('chat-menu');
  byId('delete-chat-form').onsubmit = submitChatDeletion;
  byId('delete-chat').addEventListener('cancel', event => {
    if (byId('delete-chat-submit').disabled) event.preventDefault();
  });
  byId('delete-chat').addEventListener('close', () => { deleteChatTarget = null; });
  byId('project-edit-form').onsubmit = async event => {
    event.preventDefault();
    try {
      update(await api.updateProject(editingProject, {
        name: byId('project-edit-name').value,
        section: byId('project-edit-section').value
      }));
      byId('project-edit').close();
    } catch (error) {
      byId('project-edit-feedback').textContent = String(error.message).replace(/^Error invoking remote method '[^']+': Error: /, '');
    }
  };
  menu.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      dismissChatMenu(true);
      return;
    }
    if (event.key === 'Tab') { dismissChatMenu(); return; }
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const items = Array.from(menu.querySelectorAll('[role="menuitem"]'));
    const current = items.indexOf(document.activeElement);
    const offset = event.key === 'ArrowUp' ? -1 : 1;
    items[event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 :
      (current + offset + items.length) % items.length]?.focus();
  });
  document.addEventListener('click', event => {
    if (activeChatMenu && !menu.contains(event.target) && !activeChatMenu.contains(event.target)) dismissChatMenu();
  }, true);
  window.addEventListener('resize', () => dismissChatMenu());
  document.addEventListener('scroll', event => {
    if (activeChatMenu && event.target instanceof Element && event.target.contains(activeChatMenu)) dismissChatMenu();
  }, true);
  byId('saved').addEventListener('close', () => dismissChatMenu());
  byId('chat-rename-form').onsubmit = event => {
    event.preventDefault();
    actOnChat(chatRenameTarget, 'rename', byId('chat-name-input').value)
      .then(() => byId('chat-rename').close())
      .catch(error => { byId('chat-rename-feedback').textContent = error.message; });
  };
  setInterval(() => {
    if (busy || activeChatMenu || state.settings.sidebarCollapsed || document.hidden) return;
    for (const id of expandedChats) {
      if (views.has(id)) void run(() => refreshSidebarChats(id));
    }
  }, 7000);
}

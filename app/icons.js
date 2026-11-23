'use strict';

const iconPaths = {
  pin: 'M15 3l6 6-4 1-3 4v4l-2 2-8-8 2-2h4l4-3 1-4ZM8 16l-5 5',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  compose: 'M13 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M11 16l1-4 7-7a1.4 1.4 0 0 1 2 2l-7 7-3 2Z',
  edit: 'm4 20 4-1 12-12-3-3L5 16l-1 4ZM14 7l3 3',
  section: 'M8 5h13M8 12h13M8 19h13M3 5h.01M3 12h.01M3 19h.01',
  close: 'm6 6 12 12M18 6 6 18',
  trash: 'M4 6h16m-10-3h4l1 3H9l1-3ZM6 6l1 14h10l1-14M10 10v6m4-6v6',
  eye: 'M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Zm13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  fork: 'M6 3v10a6 6 0 0 0 12 0V3M3 6l3-3 3 3m6 0 3-3 3 3M12 19v3',
  copy: 'M8 8h12v12H8V8ZM16 4H4v12',
  history: 'M3 10a9 9 0 1 1 2 8M3 4v6h6m3-3v5l4 2',
  refresh: 'M4 10a8 8 0 0 1 14-4l2 3M20 4v5h-5m5 5a8 8 0 0 1-14 4l-2-3m0 5v-5h5',
  account: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2',
  shell: 'm5 6 6 6-6 6m8 0h6',
  plus: 'M12 5v14M5 12h14',
  collapse: 'm6 9 6 6 6-6',
  grip: 'M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01',
  stop: 'M6 6h12v12H6z',
  expand: 'M9 4H4v5m11-5h5v5m0 6v5h-5m-6 0H4v-5',
  shrink: 'M4 9h5V4m11 5h-5V4m0 16v-5h5M9 20v-5H4',
  folderPlus: 'M3 7h6l2 2h10v10H3V7Zm12 4v6m-3-3h6',
  home: 'm3 11 9-7 9 7m-2-1v10h-5v-5h-4v5H5V10',
  settings: 'm10 3-.7 3-2 .9-2.8-1-2 3.4 2.1 2-.1 2.3-2 2 2 3.4 3-1 1.9 1 .6 3h4l.7-3 2-.9 2.8 1 2-3.4-2.1-2 .1-2.3 2-2-2-3.4-3 1-1.9-1-.6-3h-4Zm5 9a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  document: 'M6 3h8l4 4v14H6V3Zm8 0v5h4M9 12h6m-6 4h6',
  insert: 'M6 3h8l4 4v14H6V3Zm8 0v5h4m-6 3v6m-3-3h6'
};

function renderIcon(control, name, label, iconOnly = true) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'control-icon icon-' + name);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const stroke = document.createElementNS(ns, 'path');
  stroke.setAttribute('d', iconPaths[name]);
  svg.append(stroke);
  control.classList.toggle('icon-only', iconOnly);
  control.classList.toggle('icon-labeled', !iconOnly);
  if (iconOnly) {
    control.setAttribute('aria-label', label);
    control.title = label;
    control.replaceChildren(svg);
  } else {
    control.replaceChildren(svg, document.createTextNode(label));
  }
  return control;
}

function iconButton(name, label, action, className = '') {
  return renderIcon(button('', action, className), name, label);
}

function setupControlIcons() {
  const controls = {
    fullscreen: ['expand', 'Full screen'],
    'add-project': ['folderPlus', 'Open project folder'],
    history: ['history', 'Saved sessions'],
    refresh: ['refresh', 'Refresh limits'],
    accounts: ['account', 'Manage accounts'],
    'home-accounts': ['account', 'Manage accounts'],
    'home-refresh': ['refresh', 'Refresh usage'],
    'view-context': ['document', 'View carried context'],
    handoff: ['insert', 'Insert context prompt'],
    'retry-terminal': ['refresh', 'Retry'],
    'new-session': ['compose', 'New Codex chat'],
    shell: ['shell', 'Toggle project terminal panel'],
    'shell-new': ['plus', 'New project shell'],
    'shell-close': ['trash', 'Terminate selected terminal'],
    'shell-hide': ['collapse', 'Hide terminal panel'],
    'interrupt-terminal': ['stop', 'Interrupt terminal'],
    'close-terminal': ['close', 'Close terminal']
  };
  for (const [id, [icon, label]] of Object.entries(controls)) renderIcon(byId(id), icon, label);
  renderIcon(byId('home'), 'home', 'Home', false);
  renderIcon(byId('settings'), 'settings', 'Settings', false);
}

'use strict';

const shortcutSpec = window.workbenchShortcuts;
let capturingShortcut;

function renderShortcuts() {
  const root = byId('shortcut-list');
  const current = shortcutSpec.bindings(state.settings.shortcuts);
  root.replaceChildren();
  for (const [id, [label, fallback]] of Object.entries(shortcutSpec.actions)) {
    const row = node('div', 'shortcut-row');
    row.append(node('span', '', label));
    const capture = button(current[id], () => {
      capturingShortcut = id;
      capture.textContent = 'Press keys…';
      capture.setAttribute('aria-label', 'Press shortcut for ' + label);
      byId('shortcut-feedback').textContent = 'Press the new shortcut, or Escape to cancel.';
    }, 'shortcut-binding');
    capture.setAttribute('aria-label', 'Change ' + label + ', current shortcut ' + current[id]);
    capture.dataset.binding = id;
    row.append(capture);
    const reset = button('Reset', () => void saveBinding(id, null), 'shortcut-reset');
    reset.disabled = current[id] === fallback;
    reset.setAttribute('aria-label', 'Reset shortcut for ' + label);
    row.append(reset);
    root.append(row);
  }
}

async function saveBinding(id, chord) {
  const message = byId('shortcut-feedback');
  try {
    update(await api.setShortcut(id, chord));
    message.textContent = 'Shortcut saved.';
  } catch (error) {
    message.textContent = String(error.message).replace(/^Error invoking remote method '[^']+': Error: /, '');
  }
  renderShortcuts();
  byId('shortcut-list').querySelector('[data-binding="' + id + '"]')?.focus();
}

function handleShortcutCapture(event) {
  if (!capturingShortcut) return false;
  event.preventDefault();
  event.stopImmediatePropagation();
  if (['Control', 'Alt', 'Shift', 'Meta'].includes(event.key)) return true;
  const id = capturingShortcut;
  capturingShortcut = null;
  if (event.key === 'Escape') {
    renderShortcuts();
    byId('shortcut-feedback').textContent = 'Shortcut unchanged.';
    byId('shortcut-list').querySelector('[data-binding="' + id + '"]')?.focus();
  } else {
    const chord = shortcutSpec.fromEvent(event);
    if (chord) void saveBinding(id, chord);
    else {
      renderShortcuts();
      byId('shortcut-feedback').textContent = 'Choose a supported key combination.';
      byId('shortcut-list').querySelector('[data-binding="' + id + '"]')?.focus();
    }
  }
  return true;
}

function setupShortcutPreferences() {
  byId('shortcut-reset-all').onclick = () => run(async () => {
    capturingShortcut = null;
    update(await api.resetShortcuts());
    renderShortcuts();
    byId('shortcut-feedback').textContent = 'Default shortcuts restored.';
  });
  byId('preferences').addEventListener('close', () => { capturingShortcut = null; });
}

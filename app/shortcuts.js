'use strict';

(() => {
  const actions = Object.freeze({
    selectAll: ['Select terminal input', 'Ctrl+A', true],
    copy: ['Copy terminal selection', 'Ctrl+C', true],
    paste: ['Paste into terminal', 'Ctrl+Shift+V', true],
    interrupt: ['Interrupt terminal', 'Ctrl+Shift+X', true],
    sidebar: ['Toggle sidebar', 'Ctrl+Shift+B'],
    addProject: ['Open project folder', 'Ctrl+Shift+O'],
    general: ['Open General', 'Ctrl+Shift+G'],
    home: ['Open Home', 'Ctrl+Shift+H'],
    newChat: ['New Codex chat', 'Ctrl+Shift+N'],
    history: ['Saved sessions', 'Ctrl+Shift+L'],
    nextProject: ['Next running workspace', 'Ctrl+Tab'],
    previousProject: ['Previous running workspace', 'Ctrl+Shift+Tab'],
    settings: ['Open Settings', 'Ctrl+,'],
    fullscreen: ['Toggle full screen', 'F11']
  });
  const defaults = Object.fromEntries(Object.entries(actions).map(([id, [, key]]) => [id, key]));
  const modifier = ['Ctrl', 'Alt', 'Shift', 'Win'];
  const keyPattern = /^(?:[A-Z0-9]|F(?:[1-9]|1[0-2])|Tab|[,.]|Home|End|PageUp|PageDown|Arrow(?:Left|Right|Up|Down))$/;

  function normalize(value) {
    if (typeof value !== 'string') return null;
    const parts = value.split('+');
    const key = parts.pop();
    const modifiers = modifier.filter(name => parts.includes(name));
    if (!keyPattern.test(key) || modifiers.length !== parts.length) return null;
    if (!/^F\d+$/.test(key) && !modifiers.some(name => name === 'Ctrl' || name === 'Alt')) return null;
    if ((key === 'F4' && modifiers.includes('Alt')) || modifiers.includes('Win')) return null;
    return [...modifiers, key].join('+');
  }

  function fromEvent(event) {
    const key = event.key?.length === 1 ? event.key.toUpperCase() : event.key;
    if (!key) return null;
    return normalize([
      event.ctrlKey && 'Ctrl', event.altKey && 'Alt', event.shiftKey && 'Shift', event.metaKey && 'Win', key
    ].filter(Boolean).join('+'));
  }

  function bindings(overrides) {
    return { ...defaults, ...overrides };
  }

  function change(overrides, id, value) {
    if (!Object.hasOwn(actions, id)) throw new Error('Unknown shortcut.');
    const next = { ...overrides };
    if (value === null) delete next[id];
    else {
      const chord = normalize(value);
      if (!chord) throw new Error('Use a key with Ctrl or Alt, or a function key.');
      if (chord === 'Ctrl+C' && id !== 'copy') throw new Error('Ctrl+C is reserved for copying.');
      next[id] = chord;
    }
    const current = bindings(next);
    const collision = Object.entries(current).find(([other, chord]) => other !== id && chord === current[id]);
    if (collision) throw new Error('This shortcut is already used for ' + actions[collision[0]][0] + '.');
    return next;
  }

  const api = { actions, defaults, fromEvent, bindings, change };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else window.workbenchShortcuts = api;
})();

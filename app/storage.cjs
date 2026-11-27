'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const shortcuts = require('./shortcuts.js');
const { agentCatalog, isCodexAccount } = require('./agent-catalog.js');
const { validateCustomCommand } = require('./custom-cli.cjs');

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const defaults = { appearance: 'glass', usage: 'used', fontSize: 14, sandbox: 'auto', sidebarCollapsed: false };
const projectKey = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);

function atomicJson(file, value) {
  const temporary = file + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(temporary, JSON.stringify(value, null, 2), { mode: 0o600 });
    fs.renameSync(temporary, file);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}

function storeAt(root) {
  fs.mkdirSync(root, { recursive: true });
  const file = path.join(root, 'workspace.json');
  let state;
  try {
    state = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(state.projects) || !Array.isArray(state.accounts) || !state.settings) {
      throw new Error('Workspace data has an unsupported format.');
    }
    state.settings = { ...defaults, ...state.settings };
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    let oldProjects = [];
    try {
      oldProjects = fs.readFileSync(path.join(root, 'recent-projects.txt'), 'utf8')
        .split(/\r?\n/).filter(folder => path.isAbsolute(folder)).slice(0, 20);
    } catch (legacyError) {
      if (legacyError.code !== 'ENOENT') throw legacyError;
    }
    const projects = oldProjects.map(folder => ({ id: randomUUID(), folder }));
    state = {
      projects, accounts: [{ id: randomUUID(), name: 'Codex 1' }],
      selectedProject: projects[0]?.id ?? null,
      settings: defaults, positions: {}
    };
    atomicJson(file, state);
  }

  state.accountPositions ??= {};
  state.agentSelections ??= {};
  const accountIds = new Set(state.accounts.map(entry => entry.id));
  const savedOrder = Array.isArray(state.profileOrder) ? state.profileOrder.filter(id => accountIds.has(id)) : [];
  state.profileOrder = [...new Set([...savedOrder, ...accountIds])];
  state.chatMetadata ??= {};
  state.settings.shortcuts ??= {};
  for (const [projectId, position] of Object.entries(state.positions)) {
    state.accountPositions[projectId] ??= {};
    state.accountPositions[projectId][position.accountId] ??= position;
  }
  for (const entry of state.accounts) delete entry.model;

  function change(edit) {
    const next = structuredClone(state);
    const result = edit(next);
    atomicJson(file, next);
    state = next;
    return result;
  }

  function account(id) {
    const item = state.accounts.find(entry => entry.id === id);
    if (!item || !uuid.test(id)) throw new Error('This account is unavailable.');
    return item;
  }

  function project(id) {
    const item = state.general?.id === id ? state.general : state.projects.find(entry => entry.id === id);
    if (!item || !uuid.test(id)) throw new Error('This project is unavailable.');
    return item;
  }

  function accountHome(id) {
    if (!isCodexAccount(account(id))) throw new Error('Select a Codex profile for this action.');
    const home = path.join(root, 'profiles', id);
    fs.mkdirSync(home, { recursive: true });
    try {
      fs.writeFileSync(path.join(home, 'config.toml'), 'cli_auth_credentials_store = "file"\n', { flag: 'wx' });
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    return home;
  }

  function nameFor(raw) {
    if (typeof raw !== 'string') throw new Error('Enter an account name.');
      const name = raw.trim();
    if (!name || name.length > 36) throw new Error('Use a name between 1 and 36 characters.');
    return name;
  }

  return {
    root, project, account, accountHome,
    snapshot: () => structuredClone(state),
    skillsFolder: () => state.settings.skillsFolder || null,
    setSkillsFolder(folder) {
      change(next => {
        if (folder) next.settings.skillsFolder = folder;
        else delete next.settings.skillsFolder;
      });
    },
    addProject(folder) {
      if (!path.isAbsolute(folder) || !fs.statSync(folder).isDirectory()) throw new Error('Choose a project folder.');
      return change(next => {
        let selected = next.projects.find(item => projectKey(item.folder) === projectKey(folder));
        if (!selected) {
          selected = { id: randomUUID(), folder: path.resolve(folder) };
          next.projects.unshift(selected);
        }
        next.selectedProject = selected.id;
        return selected;
      });
    },
    openGeneral() {
      const folder = path.join(root, 'general');
      fs.mkdirSync(folder, { recursive: true });
      if (!state.general || state.selectedProject !== state.general.id) {
        change(next => {
          next.general ??= { id: randomUUID(), folder, general: true };
          next.general.folder = folder;
          next.selectedProject = next.general.id;
        });
      }
      return state.general;
    },
    setShortcut(id, chord) {
      change(next => { next.settings.shortcuts = shortcuts.change(next.settings.shortcuts, id, chord); });
    },
    resetShortcuts() {
      change(next => { next.settings.shortcuts = {}; });
    },
    setChatMetadata(accountId, threadId, patch) {
      account(accountId);
      if (!uuid.test(threadId)) throw new Error('Invalid conversation ID.');
      const key = accountId + ':' + threadId;
      change(next => {
        if (patch === null) delete next.chatMetadata[key];
        else next.chatMetadata[key] = { ...next.chatMetadata[key], ...patch };
      });
    },
    removeChatMetadata(projectId, accountId, threadId) {
      change(next => {
        delete next.chatMetadata[accountId + ':' + threadId];
        for (const position of [next.positions[projectId], next.accountPositions[projectId]?.[accountId]]) {
          if (position?.accountId === accountId && position.threadId === threadId) position.threadId = null;
        }
      });
    },
    selectProject(id) {
      project(id);
      change(next => { next.selectedProject = id; });
    },
    updateProject(id, patch) {
      if (project(id).general) throw new Error('General has its own sidebar section.');
      if (!patch || typeof patch !== 'object') throw new Error('Invalid project settings.');
      const values = {};
      for (const [key, maximum] of [['name', 80], ['section', 40]]) {
        if (!Object.hasOwn(patch, key)) continue;
        if (typeof patch[key] !== 'string') throw new Error('Enter a valid project ' + key + '.');
        const value = patch[key].trim().replace(/\s+/g, ' ');
        if (value.length > maximum) throw new Error('Use up to ' + maximum + ' characters for the project ' + key + '.');
        values[key] = value;
      }
      if (typeof patch.pinned === 'boolean') values.pinned = patch.pinned;
      if (values.section) {
        values.section = state.projects.find(item => item.section?.toLowerCase() === values.section.toLowerCase())?.section || values.section;
      }
      change(next => Object.assign(next.projects.find(item => item.id === id), values));
    },
    removeProject(id) {
      if (project(id).general) throw new Error('General cannot be removed.');
      change(next => {
        next.projects = next.projects.filter(item => item.id !== id);
        delete next.positions[id];
        delete next.accountPositions[id];
        delete next.agentSelections[id];
        if (next.selectedProject === id) next.selectedProject = next.projects[0]?.id ?? null;
      });
    },
    addAccount(input) {
      const provider = typeof input === 'string' ? 'codex' : input?.provider;
      if (!Object.hasOwn(agentCatalog, provider)) throw new Error('Choose an agent type.');
      const entry = { id: randomUUID(), name: nameFor(typeof input === 'string' ? input : input.name) };
      if (provider !== 'codex') entry.provider = provider;
      if (provider === 'custom' || (provider !== 'codex' && input.command?.trim?.())) {
        const command = validateCustomCommand({ command: input.command, args: input.args || [] });
        entry.command = command.name;
        entry.args = command.args;
      }
      change(next => {
        next.accounts.push(entry);
        next.profileOrder.push(entry.id);
      });
      return entry;
    },
    moveProfile(id, targetId, after) {
      account(id);
      account(targetId);
      if (id === targetId) return;
      change(next => {
        const order = next.profileOrder.filter(entry => entry !== id);
        order.splice(order.indexOf(targetId) + Number(after === true), 0, id);
        next.profileOrder = order;
      });
    },
    renameAccount(id, name) {
      account(id);
      change(next => { next.accounts.find(item => item.id === id).name = nameFor(name); });
    },
    setAgentUsageFile(id, file) {
      if (isCodexAccount(account(id))) throw new Error('Codex usage comes from Codex.');
      if (file !== null && (!path.isAbsolute(file) || file.startsWith('\\\\') || path.extname(file).toLowerCase() !== '.json')) {
        throw new Error('Select a local JSON file.');
      }
      change(next => {
        const entry = next.accounts.find(item => item.id === id);
        if (file === null) delete entry.usageFile;
        else entry.usageFile = file;
      });
    },
    removeAccount(id) {
      account(id);
      change(next => {
        next.accounts = next.accounts.filter(item => item.id !== id);
        next.profileOrder = next.profileOrder.filter(entry => entry !== id);
        for (const key of Object.keys(next.chatMetadata)) if (key.startsWith(id + ':')) delete next.chatMetadata[key];
        delete next.settings.defaultAccount;
        for (const positions of Object.values(next.accountPositions)) delete positions[id];
        for (const projectId of Object.keys(next.positions)) {
          if (next.positions[projectId].accountId === id) delete next.positions[projectId];
        }
        for (const [projectId, selected] of Object.entries(next.agentSelections)) {
          if (selected === id) delete next.agentSelections[projectId];
        }
        if (state.settings.defaultAccount && state.settings.defaultAccount !== id) {
          next.settings.defaultAccount = state.settings.defaultAccount;
        }
      });
    },
    setPosition(projectId, accountId, threadId, pendingHandoff) {
      project(projectId);
      account(accountId);
      change(next => {
        const position = { accountId, threadId, openedAt: Date.now(), pendingHandoff };
        next.positions[projectId] = position;
        next.accountPositions[projectId] ??= {};
        next.accountPositions[projectId][accountId] = position;
        next.selectedProject = projectId;
        delete next.agentSelections[projectId];
      });
    },
    selectAgent(projectId, accountId) {
      project(projectId);
      if (accountId !== null && isCodexAccount(account(accountId))) throw new Error('Select a non-Codex agent.');
      change(next => {
        if (accountId === null) delete next.agentSelections[projectId];
        else next.agentSelections[projectId] = accountId;
        next.selectedProject = projectId;
      });
    },
    setSettings(patch) {
      if (!patch || typeof patch !== 'object') throw new Error('Invalid settings.');
      const updated = {};
      if ('appearance' in patch && ['glass', 'solid'].includes(patch.appearance)) {
        updated.appearance = patch.appearance;
      }
      if ('usage' in patch && ['used', 'remaining'].includes(patch.usage)) updated.usage = patch.usage;
      if ('fontSize' in patch && Number.isInteger(patch.fontSize) && patch.fontSize >= 11 && patch.fontSize <= 22) {
        updated.fontSize = patch.fontSize;
      }
      if (['auto', 'elevated', 'unelevated'].includes(patch.sandbox)) updated.sandbox = patch.sandbox;
      if (typeof patch.sidebarCollapsed === 'boolean') updated.sidebarCollapsed = patch.sidebarCollapsed;
      if (Number.isInteger(patch.sidebarWidth) && patch.sidebarWidth >= 170 && patch.sidebarWidth <= 520) updated.sidebarWidth = patch.sidebarWidth;
      if ('defaultAccount' in patch) updated.defaultAccount = account(patch.defaultAccount).id;
      change(next => Object.assign(next.settings, updated));
    }
  };
}

module.exports = { storeAt, projectKey, uuid };

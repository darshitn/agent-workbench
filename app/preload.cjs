'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const actions = {
  bootstrap: 'bootstrap',
  openTerminalUrl: 'terminal:open-url',
  appUpdateState: 'app-update:state', checkAppUpdate: 'app-update:check', openReleases: 'app-update:releases',
  downloadAppUpdate: 'app-update:download', installAppUpdate: 'app-update:install',
  listSkills: 'skills:list', importSkill: 'skills:import', deleteSkill: 'skills:delete', openSkillsFolder: 'skills:folder',
  chooseSkillsFolder: 'skills:choose-folder', resetSkillsFolder: 'skills:reset-folder',
  openGeneral: 'general:open', chatAction: 'chat:action', setShortcut: 'shortcut:set', resetShortcuts: 'shortcut:reset',
  addProject: 'project:add', selectProject: 'project:select', removeProject: 'project:remove', updateProject: 'project:update', history: 'project:history',
  addAccount: 'account:add', renameAccount: 'account:rename', removeAccount: 'account:remove', moveProfile: 'account:move',
  selectAgent: 'agent:select', agentGuide: 'agent:guide', linkAgentUsage: 'agent:usage-file',
  tokenUsage: 'account:tokens', refreshAccounts: 'account:refresh', login: 'account:login', cancelLogin: 'account:cancel',
  openLogin: 'account:browser', copyLogin: 'account:copy', saveSettings: 'settings:save',
  updateRuntime: 'runtime:update', openCodexInstructions: 'runtime:instructions', checkSandbox: 'runtime:sandbox',
  listTerminals: 'terminal:list', openTerminal: 'terminal:open', closeTerminal: 'terminal:close', writeTerminal: 'terminal:write',
  copyTerminal: 'terminal:copy', pasteTerminal: 'terminal:paste', resizeTerminal: 'terminal:resize', handoffContext: 'terminal:context', insertHandoff: 'terminal:handoff', fullscreen: 'window:fullscreen'
};
const events = {
  onAppUpdate: 'app-update',
  onData: 'terminal-data', onExit: 'terminal-exit', onTerminalClosed: 'terminal-closed', onLogin: 'account-login', onAccountStatus: 'account-status', onFullscreen: 'fullscreen-changed'
};
const api = {};
for (const [name, channel] of Object.entries(actions)) api[name] = (...args) => ipcRenderer.invoke(channel, ...args);
for (const [name, channel] of Object.entries(events)) {
  api[name] = handler => {
    const wrapped = (_event, value) => handler(value);
    ipcRenderer.on(channel, wrapped);
    return () => ipcRenderer.removeListener(channel, wrapped);
  };
}
contextBridge.exposeInMainWorld('workbench', api);

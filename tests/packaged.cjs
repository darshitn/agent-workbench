'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { app } = require('electron');

async function verifyPackage() {
  const project = path.join(__dirname, '..');
  const mac = process.platform === 'darwin';
  const packed = mac ? path.join(project, 'dist', process.arch === 'arm64' ? 'mac-arm64' : 'mac', 'AgentWorkbench.app', 'Contents', 'Resources', 'app.asar')
    : path.join(project, 'dist', 'win-unpacked', 'resources', 'app.asar');
  fs.mkdirSync(path.join(project, 'obj'), { recursive: true });
  const scratch = fs.mkdtempSync(path.join(project, 'obj', 'packaged-smoke-'));
  const { boot } = require(path.join(packed, 'app', 'main.cjs'));
  const window = await boot({
    root: path.join(scratch, 'local'),
    skillRoot: path.join(scratch, 'skills'),
    show: false,
    pickDirectory: async () => ({ filePaths: [scratch], canceled: false })
  });
  const renderer = script => window.webContents.executeJavaScript(script);
  assert.equal(await renderer('document.title'), 'Agent Workbench');
  assert.equal(await renderer('window.workbench.appUpdateState().then(state => state.phase)'), 'unavailable');
  assert.ok(await renderer('typeof Terminal === "function"'));
  const projectId = await renderer('window.workbench.addProject().then(result => result.id)');
  const id = await renderer('window.workbench.openTerminal(' + JSON.stringify({
    projectId, kind: 'shell', cols: 80, rows: 12
  }) + ').then(result => result.id)');
  const command = mac ? "printf '%s%s\\n' PACKAGED_ PTY_READY\r" : "Write-Output ('PACKAGED_' + 'PTY_READY')\r";
  await renderer('window.workbench.writeTerminal(' + JSON.stringify(id) + ', ' + JSON.stringify(command) + ')');
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    const terminals = await renderer('window.workbench.listTerminals()');
    if (terminals.find(terminal => terminal.id === id)?.backlog.includes('PACKAGED_PTY_READY')) {
      await renderer('window.workbench.closeTerminal(' + JSON.stringify(id) + ')');
      console.log('Packaged renderer and native project shell confirmed.');
      app.quit();
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 60));
  }
  throw new Error('The packaged terminal did not return its command output.');
}

verifyPackage().catch(error => { console.error(error); app.exit(1); });

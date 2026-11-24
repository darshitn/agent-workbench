'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { fileURLToPath } = require('node:url');
const { app, BrowserWindow } = require('electron');

async function checkSite() {
  const root = path.join(__dirname, '..');
  const site = path.join(root, 'dist', 'site');
  const scratch = path.join(root, 'obj');
  fs.mkdirSync(scratch, { recursive: true });
  app.setPath('userData', fs.mkdtempSync(path.join(scratch, 'site-test-')));
  await app.whenReady();
  const window = new BrowserWindow({ show: false, useContentSize: true, width: 1280, height: 900 });
  const evaluate = code => window.webContents.executeJavaScript(code);
  await window.loadFile(path.join(site, 'index.html'));
  for (const width of [1280, 768, 375, 320]) {
    window.setContentSize(width, 880);
    await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth'), 'Page fits ' + width);
    const tourHeight = await evaluate(`document.querySelector('nav a[href="#tour"]').getBoundingClientRect().height`);
    assert.ok(tourHeight >= 44, 'Tour navigation is available at ' + width);
    for (const screen of ['workspace', 'home']) {
      await evaluate('document.querySelector(' + JSON.stringify('[data-screen="' + screen + '"]') + ').click()');
      assert.equal(await evaluate('document.querySelector("[aria-pressed=true]").dataset.screen'), screen);
      await evaluate('document.querySelector("#preview").decode()');
      assert.ok(await evaluate('document.querySelector("#preview").naturalWidth > 1000'));
      assert.ok(await evaluate('document.querySelector("#full-preview").href === document.querySelector("#preview").src'));
    }
    await evaluate('Promise.allSettled(document.getAnimations().map(animation => animation.finished)).then(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))');
    fs.writeFileSync(path.join(scratch, 'landing-' + width + '.png'), (await window.webContents.capturePage()).toPNG());
  }
  window.webContents.debugger.attach();
  await window.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }]
  });
  await window.loadFile(path.join(site, 'index.html'));
  assert.ok(await evaluate('matchMedia("(prefers-reduced-motion: reduce)").matches'));
  await window.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
  await evaluate('document.querySelector("[data-screen=workspace]").focus()');
  for (const type of ['keyDown', 'keyUp']) {
    await window.webContents.debugger.sendCommand('Input.dispatchKeyEvent', {
      type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: type === 'keyDown' ? '\r' : ''
    });
  }
  await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  assert.equal(await evaluate('document.querySelector("[aria-pressed=true]").dataset.screen'), 'workspace');
  await evaluate('document.querySelector("#preview").decode()');
  assert.equal(await evaluate('document.getAnimations().length'), 0);
  window.webContents.debugger.detach();
  await evaluate('document.querySelector(".action").click()');
  assert.equal(await evaluate('location.hash'), '#downloads');
  const release = await evaluate('window.workbenchRelease');
  if (release) assert.equal(await evaluate('document.querySelector("#builds a").href'), release);
  const links = await evaluate('Array.from(document.querySelectorAll("a[download]"), a => a.href)');
  assert.equal(links.length, await evaluate('window.workbenchDownloads.length'));
  for (const link of links) assert.ok(fs.statSync(fileURLToPath(link)).size > 0);
  await window.loadFile(path.join(root, 'site', 'index.html'));
  assert.match(await evaluate('document.querySelector("#builds").textContent'), /npm start/);
  console.log('Landing page passed at 1280, 768, 375 and 320px, including keyboard selection, reduced motion and ' + links.length + ' package links.');
  app.quit();
}

checkSite().catch(error => { console.error(error); app.exit(1); });

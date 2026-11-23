'use strict';

const { EventEmitter } = require('node:events');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { workbenchUpdater } = require('../app/app-update.cjs');

test('an update shows release notes and requires consent to download and restart', async () => {
  const native = new EventEmitter();
  let downloads = 0;
  let installs = 0;
  let restartApproved = false;
  const states = [];
  native.checkForUpdates = async () => native.emit('update-available', {
    version: '0.2.0', releaseNotes: 'Improved terminal tabs.', releaseDate: '2026-11-22'
  });
  native.downloadUpdate = async () => {
    downloads++;
    native.emit('download-progress', { percent: 42.3 });
    native.emit('update-downloaded');
  };
  native.quitAndInstall = (silent, relaunch) => {
    assert.equal(silent, false);
    assert.equal(relaunch, true);
    installs++;
  };
  const app = workbenchUpdater(native, '0.1.0', state => states.push(state), async () => restartApproved);
  await app.install();
  const available = await app.check();
  assert.equal(available.phase, 'available');
  assert.equal(available.nextVersion, '0.2.0');
  assert.equal(available.notes, 'Improved terminal tabs.');
  assert.equal(downloads, 0);
  assert.equal(native.autoDownload, false);
  assert.equal(native.autoInstallOnAppQuit, false);
  await Promise.all([app.download(), app.download()]);
  assert.equal(downloads, 1);
  assert.ok(states.some(state => state.phase === 'downloading' && state.percent === 42));
  assert.equal(app.snapshot().phase, 'ready');
  await app.install();
  assert.equal(installs, 0);
  assert.equal(app.snapshot().phase, 'ready');
  restartApproved = true;
  await Promise.all([app.install(), app.install()]);
  assert.equal(installs, 1);
});

test('an update error can be retried, and a source build does not check for updates', async () => {
  const native = new EventEmitter();
  native.checkForUpdates = async () => { throw new Error('Service unavailable'); };
  const app = workbenchUpdater(native, '0.1.0', () => {}, async () => true);
  assert.equal((await app.check()).phase, 'error');
  native.checkForUpdates = async () => native.emit('update-available', { version: '0.2.0' });
  assert.equal((await app.check()).phase, 'available');
  native.downloadUpdate = async () => { throw new Error('Verification failed'); };
  assert.equal((await app.download()).phase, 'available');
  assert.match(app.snapshot().error, /verified/);
  native.checkForUpdates = async () => { throw new Error('Offline'); };
  assert.equal((await app.check()).phase, 'error');
  assert.equal(app.snapshot().nextVersion, null);
  native.checkForUpdates = async () => native.emit('update-available', { version: '0.2.0', releaseNotes: [null, { note: 'Fixed startup.' }] });
  assert.equal((await app.check()).notes, 'Fixed startup.');
  native.checkForUpdates = async () => null;
  assert.equal((await app.check()).phase, 'current');
  assert.equal(app.snapshot().nextVersion, null);
  const source = workbenchUpdater(null, '0.1.0', () => assert.fail(), async () => assert.fail());
  assert.equal((await source.check()).phase, 'unavailable');
});

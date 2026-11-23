'use strict';

function workbenchUpdater(updater, version, publish, confirmRestart) {
  let state = { version, phase: updater ? 'idle' : 'unavailable' };
  const snapshot = () => ({ ...state });
  const set = patch => {
    state = { ...state, ...patch };
    publish(snapshot());
  };
  const noRelease = { nextVersion: null, notes: null, releaseDate: null, percent: 0 };
  const checkFailed = () => set({
    ...noRelease, phase: 'error', error: 'Could not check for updates. Try again later.'
  });
  const current = () => set({ ...noRelease, phase: 'current', error: null });

  if (updater) {
    updater.autoDownload = false;
    updater.autoInstallOnAppQuit = false;
    updater.allowPrerelease = false;
    updater.allowDowngrade = false;
    updater.disableWebInstaller = true;
    updater.on('update-available', info => {
      const notes = Array.isArray(info.releaseNotes)
        ? info.releaseNotes.map(entry => entry?.note).filter(note => typeof note === 'string').join('\n\n')
        : info.releaseNotes;
      set({
        phase: 'available', nextVersion: info.version,
        notes: typeof notes === 'string' ? notes.slice(0, 24000) : '',
        releaseDate: typeof info.releaseDate === 'string' ? info.releaseDate : null,
        error: null
      });
    });
    updater.on('update-not-available', current);
    updater.on('download-progress', progress => {
      if (state.phase === 'downloading' && Number.isFinite(progress.percent)) {
        set({ percent: Math.max(0, Math.min(100, Math.round(progress.percent))) });
      }
    });
    updater.on('update-downloaded', () => set({ phase: 'ready', percent: 100, error: null }));
    updater.on('error', () => {
      if (state.phase === 'checking') checkFailed();
      else if (state.phase === 'downloading') set({ phase: 'available', error: 'The update could not be downloaded or verified. Try again later.' });
      else if (state.phase === 'installing') set({ phase: 'ready', error: 'The installer could not start. Try restarting the app and checking again.' });
    });
  }

  return {
    snapshot,
    async check() {
      if (!updater || !['idle', 'current', 'error', 'available'].includes(state.phase)) return snapshot();
      set({ phase: 'checking', error: null });
      try {
        await updater.checkForUpdates();
        if (state.phase === 'checking') current();
      } catch {
        if (state.phase === 'checking') checkFailed();
      }
      return snapshot();
    },
    async download() {
      if (state.phase !== 'available') return snapshot();
      set({ phase: 'downloading', percent: 0, error: null });
      try { await updater.downloadUpdate(); }
      catch {
        if (state.phase === 'downloading') set({ phase: 'available', error: 'The update could not be downloaded or verified. Try again later.' });
      }
      return snapshot();
    },
    async install() {
      if (state.phase !== 'ready') return snapshot();
      set({ phase: 'confirming' });
      try {
        if (!await confirmRestart()) {
          set({ phase: 'ready' });
          return snapshot();
        }
        set({ phase: 'installing', error: null });
        updater.quitAndInstall(false, true);
      } catch {
        set({ phase: 'ready', error: 'The installer could not start. Try restarting the app and checking again.' });
      }
      return snapshot();
    }
  };
}

module.exports = { workbenchUpdater };

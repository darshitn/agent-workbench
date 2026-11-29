'use strict';

let updateState;

function renderAppUpdate(next) {
  updateState = next;
  const { phase, version, nextVersion, notes, releaseDate, percent, error } = next;
  const pending = ['checking', 'downloading', 'confirming', 'installing'].includes(phase);
  const ready = phase === 'ready' || phase === 'confirming';
  const alert = byId('update-alert');
  alert.hidden = !nextVersion || ['current', 'unavailable'].includes(phase);
  alert.textContent = ready ? 'Update ready' : phase === 'downloading' ? 'Downloading update' : 'Update available';
  byId('app-update-version').textContent = 'Installed version ' + version;
  byId('app-update-status').textContent = error || {
    unavailable: 'Download the newest desktop preview from GitHub Releases.',
    idle: 'Workbench checks for updates automatically.',
    checking: 'Checking for updates…',
    current: 'You’re up to date.',
    available: 'Review the changes and update when you’re ready.',
    downloading: 'Downloading… ' + percent + '%',
    ready: 'The update is ready. Restart Workbench to install it.',
    confirming: 'Waiting for restart confirmation…',
    installing: 'Restarting to install the update…'
  }[phase] || '';
  byId('app-update-check').disabled = pending || ready;
  byId('app-update-check').textContent = phase === 'unavailable' ? 'Open downloads' : 'Check for updates';
  byId('app-update-release').hidden = !nextVersion;
  byId('app-update-release-title').textContent = nextVersion ? 'Version ' + nextVersion : '';
  const date = releaseDate ? new Date(releaseDate) : null;
  byId('app-update-date').textContent = date && Number.isFinite(date.getTime()) ? date.toLocaleDateString() : '';
  // Release text is supplied by the publisher and never inserted as HTML.
  byId('app-update-notes').textContent = notes?.trim() || 'Release notes were not included.';
  const progress = byId('app-update-progress');
  progress.hidden = phase !== 'downloading';
  progress.value = percent || 0;
  const action = byId('app-update-action');
  action.hidden = phase !== 'available' && !ready;
  action.disabled = pending;
  action.textContent = ready ? 'Restart and install' : 'Update and restart';
}

function setupAppUpdates() {
  const unsubscribe = api.onAppUpdate(renderAppUpdate);
  window.addEventListener('pagehide', unsubscribe, { once: true });
  void run(async () => {
    const initial = await api.appUpdateState();
    if (!updateState) renderAppUpdate(initial);
  });
  byId('update-alert').onclick = () => showSettings('updates-panel');
  byId('app-update-check').onclick = () => run(() =>
    updateState?.phase === 'unavailable' ? api.openReleases() : api.checkAppUpdate());
  byId('app-update-action').onclick = () => run(async () => {
    if (updateState?.phase === 'ready') return api.installAppUpdate();
    if (updateState?.phase === 'available') {
      const downloaded = await api.downloadAppUpdate();
      if (downloaded.phase === 'ready') return api.installAppUpdate();
    }
  });
}

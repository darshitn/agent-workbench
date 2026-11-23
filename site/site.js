'use strict';
const screens = {
  home: ['workbench.webp', 'Workbench Home with agent profile cards and a daily Codex token chart', 'See account limits, reset times, and daily Codex token totals at a glance.'],
  workspace: ['workspace.webp', 'Project workspace with a row of agent profiles above the embedded terminal', 'Select a profile to work in its terminal while your other agents keep running.']
};
const buttons = document.querySelectorAll('[data-screen]');
for (const button of buttons) {
  button.addEventListener('click', () => {
    const [file, alt, caption] = screens[button.dataset.screen];
    const preview = document.querySelector('#preview');
    preview.src = 'assets/' + file;
    preview.alt = alt;
    document.querySelector('#full-preview').href = preview.src;
    document.querySelector('#caption').textContent = caption;
    for (const item of buttons) item.setAttribute('aria-pressed', String(item === button));
  });
}
const builds = document.querySelector('#builds');
if (window.workbenchRelease) {
  const link = document.createElement('a');
  link.className = 'download';
  link.href = window.workbenchRelease;
  link.textContent = 'View downloads on GitHub ↗';
  builds.replaceChildren(link);
} else if (window.workbenchDownloads?.length) {
  builds.replaceChildren();
  for (const { label, file } of window.workbenchDownloads) {
    const link = document.createElement('a');
    link.className = 'download';
    link.href = 'downloads/' + encodeURIComponent(file);
    link.download = file;
    link.textContent = label;
    builds.append(link);
  }
  const note = document.createElement('small');
  note.textContent = 'Local preview builds for testing.';
  builds.append(note);
}

'use strict';
const $ = selector => document.querySelector(selector);
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const motions = new Set();
function settle(element, distance = 3, duration = 180) {
  if (reduce.matches || document.documentElement.dataset.input === 'keyboard' || !element.animate) return;
  element.getAnimations().forEach(animation => animation.cancel());
  const animation = element.animate([{ opacity: .66, transform: 'translateY(' + distance + 'px)' },
    { opacity: 1, transform: 'translateY(0)' }], { duration, easing: 'cubic-bezier(.23,1,.32,1)' });
  motions.add(animation);
  animation.finished.catch(() => {}).finally(() => motions.delete(animation));
}
reduce.addEventListener('change', () => { if (reduce.matches) motions.forEach(animation => animation.cancel()); });
document.addEventListener('pointerdown', () => document.documentElement.dataset.input = 'pointer', true);
document.addEventListener('keydown', () => document.documentElement.dataset.input = 'keyboard', true);

const samples = {
  Orchard: ['Codex 2', 'npm run test', '✓ 12 tests passed', 'Watching for file changes…'],
  Ledger: ['Codex 1', 'npm run dev', '✓ Development server ready', 'Listening on localhost:3000']
};
function selectProject(button) {
  const project = button.dataset.project;
  document.querySelector('.landscape').dataset.project = project;
  const [profile, command, output, lastLine] = samples[project];
  for (const item of document.querySelectorAll('[data-project]')) item.setAttribute('aria-pressed', item === button);
  $('#profile').textContent = profile;
  $('.path').firstChild.textContent = '~/projects/' + project.toLowerCase() + ' ';
  $('.cmd').textContent = '❯ ' + command;
  $('.ok').textContent = output;
  $('.result').textContent = lastLine;
  $('#hint').textContent = project === 'Orchard' ? 'Orchard restored with Codex 2. Tests are still watching.' : 'Ledger uses Codex 1. Orchard is still running.';
  settle($('#output'));
}
for (const button of document.querySelectorAll('[data-project]')) {
  button.addEventListener('click', () => {
    if (button.getAttribute('aria-pressed') !== 'true') selectProject(button);
  });
}
const viewer = $('dialog');
const capture = $('#capture');
const zoom = $('#zoom');
let opener;
function setZoom(on) {
  $('.image-scroll').classList.toggle('zoom', on);
  zoom.setAttribute('aria-pressed', on);
  zoom.textContent = on ? 'Fit image' : 'Zoom in';
}
for (const link of document.querySelectorAll('[data-view]')) {
  link.addEventListener('click', event => {
    if (!viewer.showModal || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    opener = link;
    const usage = link.href.endsWith('workbench.webp');
    $('#viewer-title').textContent = usage ? 'Usage capture' : 'Workspace capture';
    capture.alt = usage ? 'Sample account limits and daily token totals in Workbench Home.' : 'Workbench with project folders, Codex profiles and an embedded terminal.';
    $('#image-error').replaceChildren();
    capture.src = link.href;
    setZoom(false);
    viewer.showModal();
    settle(viewer, 4, 200);
  });
}
capture.addEventListener('error', () => {
  const retry = document.createElement('button');
  retry.textContent = 'Retry image';
  retry.onclick = () => { capture.src = opener.href; };
  $('#image-error').replaceChildren(capture.alt + ' Image unavailable. ', retry);
});
capture.addEventListener('load', () => $('#image-error').replaceChildren());
zoom.onclick = () => setZoom(zoom.getAttribute('aria-pressed') !== 'true');
$('#close').onclick = () => viewer.close();
viewer.addEventListener('close', () => opener?.focus({ preventScroll: true }));

for (const row of document.querySelectorAll('.build:has(a[download])')) {
  const url = row.querySelector('a').href;
  const copy = document.createElement('button');
  copy.textContent = 'Copy link';
  copy.setAttribute('aria-label', 'Copy link for ' + row.querySelector('a').textContent);
  row.append(copy);
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(url);
      copy.textContent = 'Link copied';
    } catch {
      const field = row.querySelector('input') || document.createElement('input');
      field.readOnly = true;
      field.setAttribute('aria-label', 'Desktop download URL');
      field.value = url;
      row.append(field);
      field.select();
    }
  };
}
document.querySelectorAll('details').forEach(item => item.addEventListener('toggle', () => {
  if (item.open && item.matches(':focus-within')) settle(item.querySelector('p'));
}));
$('.inline').addEventListener('click', () => $('#privacy').open = true);
if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      observer.unobserve(target);
      settle(target, 8, 250);
    }
  }, {threshold:.12});
  document.querySelectorAll('.cards article,.install>div,.faq>div').forEach(element => observer.observe(element));
}
const account = $('#account');
account.closest('label').hidden = false;
account.addEventListener('change', () => {
  const available = account.value === 'Codex 2';
  $('#quota-source').textContent = available ? 'Sample · provider quota' : 'Sample · linked report';
  $('#quota').textContent = available ? '72% remaining' : 'No report linked';
  $('#period').textContent = available ? '5-hour window' : 'Quota unavailable';
  $('.meter').hidden = !available;
  settle($('#quota'));
});

$('.chat-open').addEventListener('click', () => {
  samples.Orchard = ['Codex 2', 'Resume: Watch mode for tests', '✓ Saved conversation opened', 'Watching for file changes…'];
  const orchard = $('[data-project=Orchard]');
  selectProject(orchard);
  $('#hint').textContent = 'Saved chat reopened in Orchard with its original profile, Codex 2.';
});
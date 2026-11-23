'use strict';

const sidebarMinWidth = 170;
const sidebarMaxWidth = 520;
let sidebarDraftWidth;
let sidebarDrag;

function renderSidebarWidth() {
  const layout = byId('project-sidebar').parentElement;
  const width = sidebarDraftWidth ?? state.settings.sidebarWidth;
  if (Number.isInteger(width)) layout.style.setProperty('--sidebar-width', width + 'px');
  else layout.style.removeProperty('--sidebar-width');
}

function setupSidebarResize() {
  const sidebar = byId('project-sidebar');
  const handle = byId('sidebar-resize');
  const current = () => Math.round(sidebar.getBoundingClientRect().width);
  const maximum = () => Math.min(sidebarMaxWidth, Math.floor(innerWidth * .45));
  function refreshAccessibility() {
    if (sidebar.hidden) return;
    handle.setAttribute('aria-valuemin', String(sidebarMinWidth));
    handle.setAttribute('aria-valuemax', String(maximum()));
    handle.setAttribute('aria-valuenow', String(current()));
    handle.setAttribute('aria-valuetext', current() + ' pixels');
  }
  function preview(width) {
    sidebarDraftWidth = Math.min(maximum(), Math.max(sidebarMinWidth, Math.round(width)));
    renderSidebarWidth();
    refreshAccessibility();
  }
  function save() {
    const width = sidebarDraftWidth;
    if (width === undefined) return;
    void run(async () => {
      try { update(await api.saveSettings({ sidebarWidth: width })); }
      finally {
        if (!sidebarDrag && sidebarDraftWidth === width) {
          sidebarDraftWidth = undefined;
          renderSidebarWidth();
        }
      }
    });
  }

  handle.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary || sidebarDrag) return;
    sidebarDrag = { id: event.pointerId, x: event.clientX, width: current() };
    handle.setPointerCapture(event.pointerId);
    document.body.classList.add('sidebar-resizing');
    event.preventDefault();
  });
  handle.addEventListener('pointermove', event => {
    if (sidebarDrag?.id === event.pointerId) preview(sidebarDrag.width + event.clientX - sidebarDrag.x);
  });
  function release(event) {
    if (sidebarDrag?.id !== event.pointerId) return;
    sidebarDrag = undefined;
    document.body.classList.remove('sidebar-resizing');
    if (event.type === 'pointerup') save();
    else {
      sidebarDraftWidth = undefined;
      renderSidebarWidth();
    }
  }
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) handle.addEventListener(name, release);

  handle.addEventListener('keydown', event => {
    const widths = { ArrowLeft: current() - 16, ArrowRight: current() + 16, Home: sidebarMinWidth, End: maximum() };
    if (!Object.hasOwn(widths, event.key)) return;
    event.preventDefault();
    preview(widths[event.key]);
    save();
  });
  new ResizeObserver(refreshAccessibility).observe(sidebar);
}

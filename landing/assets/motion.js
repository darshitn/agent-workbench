"use strict";
const root = document.documentElement;
const reduce = matchMedia("(prefers-reduced-motion: reduce)");
const animations = new Set();
document.addEventListener(
  "pointerdown",
  () => root.setAttribute("data-pointer", ""),
  true,
);
document.addEventListener(
  "keydown",
  () => root.removeAttribute("data-pointer"),
  true,
);
reduce.addEventListener("change", () => {
  if (reduce.matches) for (const effect of animations) effect.cancel();
});
function enter(node, delay = 0) {
  if (reduce.matches || !node.animate) return;
  node.getAnimations().forEach((previous) => previous.cancel());
  const effect = node.animate(
    [
      { transform: "translateY(12px)", opacity: 0.68 },
      { transform: "none", opacity: 1 },
    ],
    { duration: 260, delay, easing: "cubic-bezier(.23,1,.32,1)" },
  );
  animations.add(effect);
  effect.finished.catch(() => {}).finally(() => animations.delete(effect));
}
function setupLayerStory(story) {
  const stage = story.querySelector(".layer-stage");
  const layout = story.querySelector(".layer-layout");
  const buttons = [...story.querySelectorAll("[data-layer]")];
  const readout = story.querySelector(".layer-readout");
  const pointer = story.querySelector(".layer-pointer");
  const track = story.querySelector(".model-track");
  const useTimeline =
    "ViewTimeline" in window &&
    CSS.supports("animation-range", "contain 0% contain 100%");
  const tracks = [
    [
      ".lid",
      ["translate(0, 0)", "translate(-3%, -9%)", "translate(-5%, -12%)"],
    ],
    [".core", ["translate(0, 0)", "translate(1%, 1%)", "translate(-1%, -3%)"]],
    [".base", ["translate(0, 0)", "translate(0, 2%)", "translate(3%, 6%)"]],
    [".model-track i", ["scaleX(.08)", "scaleX(.54)", "scaleX(1)"]],
  ];
  let effects = [];
  let visible = false;
  let frame = 0;
  let selected = -1;

  function select(index) {
    if (index === selected) return;
    selected = index;
    story.dataset.layerIndex = String(index);
    buttons.forEach((button, i) =>
      button.setAttribute("aria-pressed", String(i === index)),
    );
    const name = buttons[index].querySelector("strong").textContent;
    readout.querySelector("b").textContent = name;
    pointer.textContent = name;
    readout.lastChild.textContent = " · 0" + (index + 1) + " / 03";
  }

  function sync() {
    frame = 0;
    if (!story.hasAttribute("data-pinned")) return;
    const rect = story.getBoundingClientRect();
    const progress = Math.max(
      0,
      Math.min(1, -rect.top / (rect.height - stage.offsetHeight)),
    );
    if (!useTimeline)
      effects.forEach((effect) => {
        effect.currentTime = progress * 1000;
      });
    select(Math.round(progress * (buttons.length - 1)));
  }

  function schedule() {
    if (visible && !frame) frame = requestAnimationFrame(sync);
  }

  function configure() {
    const fits = layout.offsetHeight <= document.documentElement.clientHeight;
    const pin = fits && !reduce.matches;
    if (pin !== story.hasAttribute("data-pinned")) {
      story.toggleAttribute("data-pinned", pin);
      effects.forEach((effect) => effect.cancel());
      effects = [];
      track.hidden = !pin;
      if (pin) {
        const timeline = useTimeline
          ? new ViewTimeline({ subject: story })
          : null;
        effects = tracks.map(([selector, transforms]) => {
          const frames = transforms.map((transform) => ({ transform }));
          const options = timeline
            ? {
                timeline,
                rangeStart: "contain 0%",
                rangeEnd: "contain 100%",
                fill: "both",
              }
            : { duration: 1000, fill: "both" };
          const effect = story.querySelector(selector).animate(frames, options);
          if (!timeline) effect.pause();
          return effect;
        });
      }
    }
    if (pin) sync();
  }

  buttons.forEach((button, index) => {
    button.disabled = false;
    button.addEventListener("click", (event) => {
      if (!story.hasAttribute("data-pinned")) {
        select(index);
        return;
      }
      const rect = story.getBoundingClientRect();
      window.scrollTo({
        top:
          window.scrollY +
          rect.top +
          ((rect.height - stage.offsetHeight) * index) / (buttons.length - 1),
        behavior: event.detail ? "smooth" : "instant",
      });
    });
  });
  select(0);
  readout.hidden = false;
  pointer.hidden = false;
  configure();
  new ResizeObserver(configure).observe(layout);
  window.addEventListener("resize", configure);
  reduce.addEventListener("change", configure);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) {
      window.addEventListener("scroll", schedule, { passive: true });
      schedule();
    } else {
      window.removeEventListener("scroll", schedule);
    }
  }).observe(story);
}
setupLayerStory(document.querySelector(".layer-story"));
if (
  "IntersectionObserver" in window &&
  !CSS.supports("animation-timeline", "view()")
) {
  const observer = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries)
        if (isIntersecting) {
          observer.unobserve(target);
          enter(target);
        }
    },
    { threshold: 0.15 },
  );
  document
    .querySelectorAll(".section-head,.feature-intro,.release-grid h2")
    .forEach((el) => observer.observe(el));
}
for (const item of document.querySelectorAll(".feature-list details")) {
  item.addEventListener("toggle", () => {
    if (
      item.open &&
      root.hasAttribute("data-pointer") &&
      item.contains(document.activeElement)
    )
      enter(item.querySelector("div"));
  });
}
const diagram = document.querySelector(".routing");
const wires = [...diagram.querySelectorAll("path")];
const routes = [
  ["Local records", "Usage view", "Read token activity by account"],
  ["Shared folder", "Codex profiles", "Discover skills from one directory"],
];
function route(index, animate) {
  const [source, destination, description] = routes[index];
  diagram.setAttribute(
    "aria-label",
    source + " to " + destination + ". " + description,
  );
  diagram.querySelector("#route-input").textContent = source;
  diagram.querySelector("#route-output").textContent = destination;
  diagram.querySelector("figcaption").textContent = description;
  wires.forEach((wire, i) => {
    wire.classList.toggle("selected", i === index);
    wire.getAnimations().forEach((effect) => effect.cancel());
    if (i === index && animate && !reduce.matches) {
      const effect = wire.animate(
        [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }],
        { duration: 450, easing: "cubic-bezier(.23,1,.32,1)" },
      );
      animations.add(effect);
      effect.finished.catch(() => {}).finally(() => animations.delete(effect));
    }
  });
}
wires.forEach((wire) => wire.setAttribute("pathLength", "1"));
const disclosures = [...document.querySelectorAll(".feature-list details")];
let readingRoute;
function showReadingRoute(index, animate = false) {
  if (index === readingRoute) return;
  readingRoute = index;
  diagram.style.visibility = index < 0 ? "hidden" : "";
  disclosures.forEach((detail, i) =>
    detail.toggleAttribute("data-current", i === index),
  );
  if (index >= 0) route(index, animate);
}
function followReadingPosition() {
  const line = Math.round(document.documentElement.clientHeight * 0.42) + 1;
  let index = -1;
  for (const [i, detail] of disclosures.entries()) {
    if (
      detail.open &&
      (index === -1 || detail.getBoundingClientRect().top <= line)
    )
      index = i;
  }
  showReadingRoute(index);
}
disclosures.forEach((detail, i) => {
  detail.addEventListener("toggle", () => {
    if (detail.open && detail.matches(":focus-within"))
      showReadingRoute(i, true);
    else followReadingPosition();
  });
});
// Only the panel crossing the reading line can change the route.
let readingObserver;
function observeReadingLine() {
  readingObserver?.disconnect();
  const height = document.documentElement.clientHeight;
  const top = Math.round(height * 0.42);
  readingObserver = new IntersectionObserver(followReadingPosition, {
    rootMargin: `-${top}px 0px -${Math.max(0, height - top - 1)}px 0px`,
  });
  disclosures.forEach((detail) => readingObserver.observe(detail));
  followReadingPosition();
}
observeReadingLine();
window.addEventListener("resize", observeReadingLine);

const previewSwitch = document.querySelector(".stage-switch");
const previews = [...previewSwitch.querySelectorAll("[data-preview]")];
previewSwitch.hidden = false;
for (const button of previews) {
  button.addEventListener("click", (event) => {
    if (button.getAttribute("aria-pressed") === "true") return;
    for (const other of previews) {
      const selected = other === button;
      other.setAttribute("aria-pressed", String(selected));
      const panel = document.getElementById(other.dataset.preview);
      panel.hidden = !selected;
      if (selected && event.detail) enter(panel);
    }
  });
}

const viewer = document.querySelector("#capture-viewer");
const viewport = viewer.querySelector(".viewer-scroll");
const capture = viewer.querySelector("img");
const zoom = viewer.querySelector("[data-zoom]");
const errorNote = viewer.querySelector(".viewer-error");
let trigger;
let loadId = 0;

function setImageScale(actual) {
  viewport.toggleAttribute("data-actual", actual);
  zoom.setAttribute("aria-pressed", String(actual));
  zoom.textContent = actual ? "Fit image" : "Actual size";
  viewport.scrollLeft = actual
    ? (viewport.scrollWidth - viewport.clientWidth) / 2
    : 0;
  viewport.scrollTop = actual
    ? (viewport.scrollHeight - viewport.clientHeight) / 2
    : 0;
}

for (const link of document.querySelectorAll("[data-capture]")) {
  link.addEventListener("click", async (event) => {
    if (
      !viewer.showModal ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      event.shiftKey
    )
      return;
    event.preventDefault();
    const id = ++loadId;
    const start = link.getBoundingClientRect();
    trigger = link;
    errorNote.hidden = true;
    viewport.hidden = false;
    zoom.disabled = true;
    setImageScale(false);
    viewer.querySelector("h2").textContent = link.dataset.capture;
    capture.alt = link.querySelector("img").alt;
    capture.src = link.href;
    viewer.showModal();
    try {
      await capture.decode();
    } catch {
      if (id === loadId && viewer.open) {
        viewport.hidden = true;
        errorNote.querySelector("a").href = link.href;
        errorNote.hidden = false;
      }
      return;
    }
    if (id !== loadId || !viewer.open) return;
    zoom.disabled = false;
    if (!event.detail || reduce.matches || !capture.animate) return;
    const end = capture.getBoundingClientRect();
    const scale = Math.min(1, Math.max(0.7, start.width / end.width));
    const shift = Math.max(-36, Math.min(36, start.top - end.top));
    const effect = capture.animate(
      [
        {
          transform: "translateY(" + shift + "px) scale(" + scale + ")",
          opacity: 0.65,
        },
        { transform: "none", opacity: 1 },
      ],
      { duration: 230, easing: "cubic-bezier(.23,1,.32,1)" },
    );
    animations.add(effect);
    effect.finished.catch(() => {}).finally(() => animations.delete(effect));
  });
}
zoom.addEventListener("click", () =>
  setImageScale(!viewport.hasAttribute("data-actual")),
);
viewer
  .querySelector("[data-close]")
  .addEventListener("click", () => viewer.close());
viewer.addEventListener("close", () => {
  ++loadId;
  capture.getAnimations().forEach((effect) => effect.cancel());
  trigger?.focus({ preventScroll: true });
});

"use strict";
const root = document.documentElement;
const reduce = matchMedia("(prefers-reduced-motion: reduce)");
const instrument = document.querySelector(".instrument");
const art = instrument.querySelector(".art-tilt");
const scope = instrument.querySelector(".scope");
const hints = [
  "The working directory",
  "The agent account",
  "The saved conversation",
];
const poses = [
  "none",
  "perspective(1000px) rotateY(-5deg) translateY(-1%) scale(1.045)",
  "perspective(1000px) rotateY(5deg) translateY(-2%) scale(1.075)",
];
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
for (const btn of instrument.querySelectorAll("button")) {
  btn.addEventListener("click", (e) => {
    const i = Number(btn.dataset.layer);
    if (btn.getAttribute("aria-pressed") === "true") return;
    for (const other of instrument.querySelectorAll("button"))
      other.setAttribute("aria-pressed", other === btn);
    art.style.transitionDuration = e.detail ? "" : "0ms";
    scope.style.transitionDuration = e.detail ? "" : "0ms";
    instrument.dataset.layerIndex = String(i);
    art.style.transform = poses[i];
    scope.style.transform = "translateY(" + i * 8 + "cqi)";
    document.querySelector("#scope-label").textContent = btn.textContent;
    document.querySelector(".layer-hint").textContent = hints[i];
  });
}
if ("IntersectionObserver" in window) {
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
  ["Atlas", "Codex 1", "Resume the original conversation"],
  ["Shared folder", "Codex profiles", "Discover skills from one directory"],
  ["Local records", "Usage view", "Read token activity by account"],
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
route(0, false);
const disclosures = [...document.querySelectorAll(".feature-list details")];
disclosures.forEach((detail, i) => {
  detail.addEventListener("toggle", () => {
    const index = detail.open ? i : disclosures.findIndex((item) => item.open);
    diagram.style.visibility = index < 0 ? "hidden" : "";
    if (index >= 0) route(index, root.hasAttribute("data-pointer"));
  });
});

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

"use strict";
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { fileURLToPath } = require("node:url");
const root = path.resolve(__dirname, "../..");
const review = path.join(root, "obj", "landing-review");
const index = path.join(root, "dist/landing/index.html");
app.disableHardwareAcceleration();
app.setPath("userData", fs.mkdtempSync(path.join(review, "profile-")));

async function check() {
  await app.whenReady();
  const win = new BrowserWindow({
    show: false,
    useContentSize: true,
    width: 1440,
    height: 940,
    webPreferences: { offscreen: true, backgroundThrottling: false },
  });
  const wc = win.webContents;
  const run = (code) =>
    wc.executeJavaScript(code).catch((error) => {
      throw new Error(code, { cause: error });
    });
  const tick = () =>
    run("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");
  const click = (selector) =>
    run("document.querySelector(" + JSON.stringify(selector) + ").click()");
  const snap = async (name) => {
    await tick();
    // Offscreen Chromium can capture the previous compositor frame after a resize.
    const painted = new Promise((resolve) => wc.once("paint", resolve));
    wc.invalidate();
    await painted;
    fs.writeFileSync(
      path.join(review, name + ".png"),
      (await wc.capturePage()).toPNG(),
    );
  };
  const fit = async (width) => {
    win.setContentSize(width, 940);
    await tick();
    assert.ok(
      await run("document.documentElement.scrollWidth<=innerWidth"),
      "Overflow at " + width,
    );
  };
  await win.loadFile(index);
  await run(
    'Promise.all([document.fonts.ready,document.querySelector(".desktop-capture img").decode()]).then(()=>true)',
  );
  await run("new Promise(r=>setTimeout(r,900))");
  await snap("desktop");
  assert.ok(
    await run(
      'document.querySelector(".home-capture").offsetWidth > document.querySelector(".hero-grid").offsetWidth * .6',
    ),
    "Home occupies the wider side of the product spread",
  );
  const transform = (selector) =>
    run(
      `getComputedStyle(document.querySelector(${JSON.stringify(selector)})).transform`,
    );
  const startPreview = await transform(".product-stage");
  const startProgress = await run(
    'getComputedStyle(document.body, "::before").transform',
  );
  await run(
    'scrollTo(0, document.querySelector(".hero").offsetTop + document.querySelector(".hero").offsetHeight * .55)',
  );
  await tick();
  assert.notEqual(await transform(".product-stage"), startPreview);
  assert.notEqual(
    await run('getComputedStyle(document.body, "::before").transform'),
    startProgress,
  );
  await run("scrollTo(0,0)");
  await tick();
  assert.equal(await transform(".product-stage"), startPreview);
  async function enterSection(subject, fraction) {
    await run(`(() => {
      const rect = document.querySelector(${JSON.stringify(subject)}).getBoundingClientRect();
      scrollTo(0, scrollY + rect.top - innerHeight + ${fraction} * Math.min(innerHeight, rect.height));
    })()`);
    await tick();
  }
  for (const [subject, target] of [
    ["#lab-root", ".console"],
    ["#download", ".release-grid h2"],
  ]) {
    await enterSection(subject, 0.15);
    const early = await transform(target);
    await enterSection(subject, 0.75);
    assert.notEqual(
      await transform(target),
      early,
      target + " responds to section entry",
    );
  }
  await run("scrollTo(0,0)");
  await tick();
  wc.debugger.attach();
  const cdp = (name, args) => wc.debugger.sendCommand(name, args);
  await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
  async function press(key, n) {
    for (const type of ["keyDown", "keyUp"])
      await cdp("Input.dispatchKeyEvent", {
        type,
        key,
        code: key,
        windowsVirtualKeyCode: n,
        text: key === "Enter" && type === "keyDown" ? "\r" : "",
      });
    await tick();
  }
  for (const width of [1440, 1024, 900, 768, 701, 700, 600, 390, 375, 320]) {
    await fit(width);
    if (width === 390) await snap("mobile");
  }
  assert.ok(await run('!document.querySelector("#home-view").hidden'));
  assert.match(
    await run('document.querySelector(".home-capture img").currentSrc'),
    /home-compact\.png$/,
  );
  await click(".home-capture");
  await run('document.querySelector("#capture-image").decode()');
  assert.equal(
    await run('document.querySelector("#capture-image").naturalWidth'),
    3300,
  );
  await click("[data-close]");
  await tick();
  await click(".model-link");
  assert.equal(await run("location.hash"), "#model-view");
  await run('document.querySelector(".module").decode()');
  const activeLayer = () =>
    run('document.querySelector(".layer-story").dataset.layerIndex');
  const lidTransform = () =>
    run('getComputedStyle(document.querySelector(".lid")).transform');
  await click('[data-layer="1"]');
  await tick();
  assert.equal(await activeLayer(), "1");
  await snap("mobile-layer-model");
  await run("document.querySelector(\"[data-layer='2']\").focus()");
  await press("Enter", 13);
  assert.equal(await activeLayer(), "2");
  await fit(1440);
  async function scrub(progress) {
    await run(`(() => {
      const rect = document.querySelector(".layer-story").getBoundingClientRect();
      window.scrollTo(0, scrollY + rect.top + (rect.height - innerHeight) * ${progress});
    })()`);
    await tick();
  }
  await scrub(0.5);
  await run(
    'Promise.all([...document.querySelectorAll(".module")].map(image => image.decode())).then(() => true)',
  );
  await run("document.activeElement.blur()");
  const middlePose = await lidTransform();
  assert.equal(await activeLayer(), "1");
  await snap("desktop-layer-model");
  assert.equal(
    await run('document.querySelector(".layer-pointer").textContent'),
    "Profile",
  );
  await scrub(0.6);
  assert.notEqual(
    await lidTransform(),
    middlePose,
    "Layers move within a chapter",
  );
  await scrub(0.95);
  assert.equal(await activeLayer(), "2");
  await scrub(0.5);
  assert.equal(
    await lidTransform(),
    middlePose,
    "Reverse scroll restores the exact pose",
  );
  assert.ok(
    await run(
      'Math.abs(document.querySelector(".layer-stage").getBoundingClientRect().top) < 2',
    ),
  );
  await scrub(1.3);
  assert.ok(
    await run(
      'document.querySelector(".layer-stage").getBoundingClientRect().top < -50',
    ),
  );
  win.setContentSize(700, 320);
  await tick();
  assert.ok(
    await run(
      '!document.querySelector(".layer-story").hasAttribute("data-pinned")',
    ),
  );
  await fit(320);
  await click('[data-preview="desktop-view"]');
  await run('document.querySelector("#desktop-view .desktop-capture").focus()');
  await press("Enter", 13);
  await run('document.querySelector("#capture-image").decode()');
  assert.ok(await run('document.querySelector("#capture-viewer").open'));
  await click("[data-zoom]");
  assert.ok(
    await run(
      'document.querySelector(".viewer-scroll").hasAttribute("data-actual")',
    ),
  );
  await press("Escape", 27);
  assert.ok(await run('document.activeElement.matches(".desktop-capture")'));
  const first = await run(
    'document.querySelector(".screen-inner").textContent',
  );
  await click(".project:nth-child(2)");
  assert.match(
    await run('document.querySelector(".terminal-id").textContent'),
    /Codex 2/,
  );
  await click(".project");
  assert.equal(
    await run('document.querySelector(".screen-inner").textContent'),
    first,
  );
  async function typeValue(value) {
    await run('document.querySelector("dialog input").select()');
    await cdp("Input.insertText", { text: value });
    await tick();
  }
  await click(".add");
  await tick();
  await click("dialog .save");
  assert.match(
    await run('document.querySelector("#name-error").textContent'),
    /Enter/,
  );
  await typeValue("Atlas");
  await click("dialog .save");
  assert.match(
    await run('document.querySelector("#name-error").textContent'),
    /different/,
  );
  await typeValue("Orbit");
  await click("dialog .save");
  await tick();
  assert.match(
    await run('document.querySelector(".terminal-id").textContent'),
    /Orbit/,
  );
  await click(".views button:nth-child(2)");
  assert.match(
    await run('document.querySelector(".account-report").textContent'),
    /No report linked/,
  );
  await click(".edit");
  await typeValue("Nébula");
  await click("dialog .save");
  await tick();
  assert.match(
    await run('document.querySelector(".terminal-id").textContent'),
    /Nébula/,
  );
  await click(".edit");
  await press("Escape", 27);
  assert.equal(await run("document.activeElement.className"), "edit");
  await click(".edit");
  await tick();
  await click(".dialog-actions button");
  await tick();
  assert.equal(await run('document.querySelectorAll(".project").length'), 2);
  await cdp("Emulation.setTouchEmulationEnabled", {
    enabled: true,
    maxTouchPoints: 1,
  });
  await click(".views button");
  await click(".project");
  await run(
    'document.querySelector(".screen").scrollIntoView({block:"center"})',
  );
  const point = await run(
    '(()=>{const r=document.querySelector(".screen").getBoundingClientRect();return {x:Math.round(r.x+r.width*.75),y:Math.round(r.y+r.height/2)}})()',
  );
  await cdp("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [point],
  });
  await cdp("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [{ x: point.x - 85, y: point.y + 2 }],
  });
  await cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await tick();
  assert.equal(
    await run(
      'document.querySelector(".project[aria-pressed=true] span").textContent',
    ),
    "Signal",
  );
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
  const followFeature = async (index) => {
    const panel = ".feature-list details:nth-child(" + (index + 1) + ")";
    await run(
      `document.querySelector(${JSON.stringify(panel)}).scrollIntoView({block:"center"})`,
    );
    await tick();
    assert.ok(
      await run(
        `document.querySelector(${JSON.stringify(panel)}).hasAttribute("data-current")`,
      ),
    );
  };
  assert.equal(
    await run(
      'document.querySelectorAll(".feature-list details[open]").length',
    ),
    2,
  );
  assert.deepEqual(
    await run(
      'Array.from(document.querySelectorAll(".feature-list summary > span:last-child"), s => s.textContent)',
    ),
    ["Account usage", "Shared skill library"],
  );
  for (const i of [0, 1, 0]) await followFeature(i);
  assert.match(
    await run('document.querySelector(".routing figcaption").textContent'),
    /token activity/,
  );
  const middleSummary = ".feature-list details:nth-child(2) summary";
  await run(`document.querySelector(${JSON.stringify(middleSummary)}).focus()`);
  await press("Enter", 13);
  assert.ok(
    await run(
      '!document.querySelector(".feature-list details:nth-child(2)").open',
    ),
  );
  await press("Enter", 13);
  assert.match(
    await run('document.querySelector(".routing figcaption").textContent'),
    /directory/,
  );
  for (let i = 0; i < 2; i++) {
    const detail = ".feature-list details:nth-child(" + (i + 1) + ")";
    if (
      !(await run(
        "document.querySelector(" + JSON.stringify(detail) + ").open",
      ))
    )
      await click(detail + " summary");
    await tick();
    await run(
      "document.querySelector(" +
        JSON.stringify(detail + " img") +
        ").scrollIntoView({block:'center'})",
    );
    await run(
      "document.querySelector(" +
        JSON.stringify(detail + " img") +
        ").decode()",
    );
    await click(detail + " a[data-capture]");
    await run('document.querySelector("#capture-image").decode()');
    assert.ok(
      await run('document.querySelector("#capture-image").naturalWidth===3300'),
    );
    await click("[data-close]");
    await tick();
  }
  await click(".actions .primary");
  assert.equal(await run("location.hash"), "#download");
  for (const href of await run(
    '[...document.querySelectorAll("a[download]")].map(a=>a.href)',
  ))
    assert.ok(fs.statSync(fileURLToPath(href)).size);
  await cdp("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "reduce" }],
  });
  await click('[data-layer="0"]');
  await tick();
  assert.equal(await transform(".product-stage"), "none");
  assert.equal(
    await run('getComputedStyle(document.body, "::before").animationName'),
    "none",
  );
  assert.equal(
    await run('getComputedStyle(document.querySelector(".lid")).transform'),
    "none",
  );
  assert.ok(
    await run(
      '!document.querySelector(".layer-story").hasAttribute("data-pinned")',
    ),
  );
  for (const fixture of ["long", "empty", "one", "many"]) {
    await win.loadFile(path.join(review, "stress.html"), {
      query: { fixture },
    });
    await fit(320);
    assert.equal(
      await run('document.querySelectorAll(".project").length'),
      { long: 2, empty: 0, one: 1, many: 100 }[fixture],
    );
  }
  await win.loadFile(index);
  await run('document.documentElement.style.fontSize="200%"');
  const offenders = await run(
    '[...document.querySelectorAll("body *")].filter(e=>e.clientWidth && (e.getBoundingClientRect().right>innerWidth || e.scrollWidth>e.clientWidth+1)).slice(-25).map(e=>[e.tagName,e.className,e.clientWidth,e.scrollWidth].join("/"))',
  );
  assert.ok(
    await run("document.documentElement.scrollWidth<=innerWidth"),
    "Enlarged text overflow " + offenders,
  );
  await fit(1440);
  await win.loadFile(index);
  await cdp("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "no-preference" }],
  });
  await run("document.fonts.ready.then(() => true)");
  for (const [width, height, name] of [
    [1440, 940, "desktop-features"],
    [390, 844, "mobile-features"],
  ]) {
    win.setContentSize(width, height);
    await tick();
    await followFeature(0);
    await run('document.querySelector(".feature-list details img").decode()');
    assert.match(
      await run('document.querySelector(".feature-capture img").currentSrc'),
      width > 700 ? /usage-glass\.png$/ : /usage-glass-compact\.png$/,
    );
    await tick();
    const position = await run(
      'getComputedStyle(document.querySelector(".feature-intro")).position',
    );
    assert.equal(position, width > 700 ? "sticky" : "static");
    const capture = await cdp("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(
      path.join(review, name + ".png"),
      Buffer.from(capture.data, "base64"),
    );
  }
  await fit(1440);
  for (let i = 1; i <= 3; i++) {
    await win.loadFile(path.join(review, "direction-" + i + ".html"));
    await snap("prototype-" + i);
  }
  await win.loadFile(path.join(__dirname, "directions.html"));
  for (let i = 0; i < 3; i++) {
    await run(
      'document.querySelectorAll(".proto-picker-item")[' + i + "].click()",
    );
    await tick();
    assert.match(
      await run('document.querySelector("iframe").src'),
      new RegExp("direction-" + (i + 1)),
    );
  }
  await cdp("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "no-preference" }],
  });
  await cdp("Page.enable");
  const fallback = await cdp("Page.addScriptToEvaluateOnNewDocument", {
    source: "delete window.ViewTimeline",
  });
  await win.loadFile(index);
  assert.ok(await run('!("ViewTimeline" in window)'));
  await scrub(0.4);
  const fallbackPose = await lidTransform();
  await scrub(0.7);
  assert.notEqual(await lidTransform(), fallbackPose);
  await scrub(0.4);
  assert.equal(await lidTransform(), fallbackPose);
  await cdp("Page.removeScriptToEvaluateOnNewDocument", fallback);
  await cdp("Emulation.setScriptExecutionDisabled", { value: true });
  await win.loadFile(index);
  const doc = await cdp("DOM.getDocument", {});
  const install = await cdp("DOM.querySelectorAll", {
    nodeId: doc.root.nodeId,
    selector: ".release a,.release .build",
  });
  assert.ok(install.nodeIds.length, "Static download options");
  const photos = await cdp("DOM.querySelectorAll", {
    nodeId: doc.root.nodeId,
    selector: "a[data-capture]",
  });
  assert.equal(
    photos.nodeIds.length,
    4,
    "Every capture has a direct image fallback",
  );
  wc.debugger.detach();
  win.destroy();
  console.log(
    "Passed responsive, keyboard, sample CRUD, empty and long states, downloads, motion preference, prototypes and static fallback.",
  );
  app.quit();
}
check().catch((error) => {
  console.error(error);
  app.exit(1);
});

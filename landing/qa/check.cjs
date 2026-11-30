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
  assert.ok(await run('document.querySelector("#model-view").hidden'));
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
  await click('[data-preview="model-view"]');
  await run('document.querySelector(".module").decode()');
  await click('[data-layer="1"]');
  assert.equal(
    await run('document.querySelector(".layer-hint").textContent'),
    "The agent account",
  );
  await run("document.querySelector(\"[data-layer='2']\").focus()");
  await press("Enter", 13);
  assert.equal(
    await run('document.querySelector(".layer-hint").textContent'),
    "The saved conversation",
  );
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
  await click(".feature-list details:nth-child(2) summary");
  await tick();
  assert.match(
    await run('document.querySelector(".routing figcaption").textContent'),
    /directory/,
  );
  await click(".feature-list details:nth-child(2) summary");
  await tick();
  assert.match(
    await run('document.querySelector(".routing figcaption").textContent'),
    /original conversation/,
  );
  for (let i = 0; i < 3; i++) {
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
  assert.equal(
    await run(
      'getComputedStyle(document.querySelector(".art-tilt")).transform',
    ),
    "none",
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
    '[...document.querySelectorAll("body *")].filter(e=>e.getBoundingClientRect().right>innerWidth+1).slice(0,15).map(e=>e.className.toString())',
  );
  assert.ok(
    await run("document.documentElement.scrollWidth<=innerWidth"),
    "Enlarged text overflow " + offenders,
  );
  await fit(1440);
  await win.loadFile(index);
  await run('document.querySelector("#features").scrollIntoView()');
  await run('document.querySelector(".feature-capture img").decode()');
  await snap("desktop-features");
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
    5,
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

// Capture the shipped desktop renderer using local sample data. No CLI or account connection.
"use strict";
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "../..");
const output = path.join(root, "landing/assets/screens");
const scratch = path.join(root, "obj");
fs.mkdirSync(scratch, { recursive: true });
app.setPath("userData", fs.mkdtempSync(path.join(scratch, "desktop-images-")));
app.disableHardwareAcceleration();

function installSampleData(expose) {
  const accounts = [
    { id: "primary", name: "Codex 1" },
    { id: "secondary", name: "Codex 2" },
  ];
  const projects = ["Atlas", "Signal"].map((name) => ({
    id: name,
    name,
    folder: "D:\\Projects\\" + name,
  }));
  const now = Date.now();
  const status = (used) => ({
    state: "signed-in",
    plan: "Plus",
    buckets: [
      {
        key: "codex",
        windows: [
          { minutes: 10080, used, resets: Math.floor(now / 1000) + 3 * 86400 },
        ],
      },
    ],
  });
  const state = {
    accounts,
    projects,
    platform: "win32",
    cli: true,
    selectedProject: "Atlas",
    statuses: { primary: status(48), secondary: status(19) },
    positions: {
      Atlas: { accountId: "primary" },
      Signal: { accountId: "secondary" },
    },
    general: { id: "general", name: "General", general: true },
    settings: {
      sidebarCollapsed: false,
      usage: "remaining",
      fontSize: 15,
      appearance: "glass",
      sandbox: "auto",
      shortcuts: {},
    },
  };
  const api = {
    bootstrap: async () => state,
    refreshAccounts: async () => state,
    selectProject: async (id) => {
      state.selectedProject = id;
      return state;
    },
    resizeTerminal: async () => {},
    appUpdateState: async () => ({ phase: "unavailable", version: "0.2.2" }),
    listSkills: async () => ({
      folder: "D:\\Tools\\skills",
      custom: true,
      available: true,
      entries: ["design-review", "release-checks", "test-coverage"].map(
        (name) => ({ name, removable: true }),
      ),
    }),
    tokenUsage: async () => ({
      hasDaily: true,
      source: "local",
      lifetime: 9200000,
      buckets: [210000, 432000, 258000, 541000, 327000, 180000, 281000].map(
        (tokens, i) => ({
          tokens,
          day: new Date(now - (6 - i) * 86400000).toISOString().slice(0, 10),
        }),
      ),
    }),
    listTerminals: async () =>
      projects.map(({ id }, i) => ({
        id: "terminal-" + i,
        kind: "codex",
        projectId: id,
        accountId: accounts[i].id,
        backlog:
          "❯ Review the release checks.\r\n\r\n  ✓ 18 tests passed\r\n  ✓ Release notes updated\r\n\r\n  Ready for the next change.\r\n",
      })),
    history: async () => [
      {
        account: accounts[0],
        sessions: [
          {
            id: "release-checks",
            title: "Review the release checks",
            updated: now,
          },
          {
            id: "api-tests",
            title: "Add coverage for the API",
            updated: now - 3600000,
          },
        ],
      },
    ],
    chatAction: async () => [
      { role: "user", content: "Review the release checks before we ship." },
      {
        role: "assistant",
        content: "All 18 tests passed. The release notes are ready for review.",
      },
    ],
  };
  for (const name of [
    "onAppUpdate",
    "onData",
    "onExit",
    "onTerminalClosed",
    "onLogin",
    "onAccountStatus",
    "onFullscreen",
  ])
    api[name] = () => () => {};
  expose(api);
}
async function main() {
  await app.whenReady();
  const preload = path.join(app.getPath("userData"), "fixture-preload.cjs");
  fs.writeFileSync(
    preload,
    "(" +
      installSampleData.toString() +
      ")(api=>require('electron').contextBridge.exposeInMainWorld('workbench',api))",
  );
  const win = new BrowserWindow({
    show: false,
    width: 1100,
    height: 735,
    useContentSize: true,
    webPreferences: { preload, offscreen: true, backgroundThrottling: false },
  });
  const wc = win.webContents;
  await win.loadURL("about:blank");
  wc.debugger.attach();
  const cdp = (name, args) => wc.debugger.sendCommand(name, args);
  const run = (code) => wc.executeJavaScript(code);
  const layout = () =>
    run(
      "document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))).then(()=>true)",
    );
  const metrics = async (width, height) => {
    await cdp("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 3,
      mobile: false,
    });
    await layout();
  };

  await metrics(1100, 735);
  await win.loadFile(path.join(root, "app/index.html"));
  async function shot(name, selector, scale = 1) {
    await layout();
    const rect = await run(
      `(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:Math.floor(r.x),y:Math.floor(r.y),width:Math.ceil(r.width),height:Math.ceil(r.height)}})()`,
    );
    if (!rect.width || !rect.height)
      throw Error("Missing capture region: " + selector);
    const { data } = await cdp("Page.captureScreenshot", {
      format: "png",
      clip: { ...rect, scale },
      captureBeyondViewport: true,
    });
    const png = Buffer.from(data, "base64");
    fs.writeFileSync(path.join(output, name + ".png"), png);
    console.log(name, png.readUInt32BE(16), png.readUInt32BE(20));
  }
  async function glassPanel(name, selector) {
    // Preserve the renderer's actual panel, controls and translucent pixels.
    // Only the surroundings are removed so the plate on the landing page
    // can show through the same parts that reveal the desktop background.
    const style = await wc.insertCSS(`
      html, body { background: transparent !important; }
      body * { visibility: hidden !important; }
      ${selector}, ${selector} * { visibility: visible !important; }
      dialog::backdrop { background: transparent !important; backdrop-filter: none !important; }
    `);
    try {
      await cdp("Emulation.setDefaultBackgroundColorOverride", {
        color: { r: 0, g: 0, b: 0, a: 0 },
      });
      await shot(name, selector);
    } finally {
      await wc.removeInsertedCSS(style);
      await cdp("Emulation.setDefaultBackgroundColorOverride");
    }
  }
  await layout();
  if (
    await run(
      'document.querySelectorAll(".token-column").length!==7 || document.querySelectorAll(".running-project").length!==2',
    )
  )
    throw Error(
      "Home fixture unavailable: " +
        (await run("document.body.innerText.slice(-600)")),
    );
  await shot("usage-window", "html");
  await glassPanel("usage-glass", ".usage-card");
  await run("showSettings('skills-panel')");
  await glassPanel("skills-glass", "#preferences");
  await run("byId('preferences').close()");
  await metrics(550, 780);
  await run("state.settings.sidebarCollapsed=true;render()");
  await glassPanel("usage-glass-compact", ".usage-card");
  if (process.argv.includes("--feature-glass-only")) {
    wc.debugger.detach();
    win.destroy();
    app.quit();
    return;
  }
  await metrics(1100, 735);
  await run("state.settings.sidebarCollapsed=false;render()");
  await shot("home", "html");
  await run("focusProject('Atlas')");
  await shot("workspace", "html");
  await shot("workspace-detail", "#project-workspace", 0.75);
  await run("showSettings('skills-panel')");
  await shot("skills", "html");
  await run("byId('preferences').close();showHome()");
  await metrics(550, 780);
  await run("state.settings.sidebarCollapsed=true;render()");
  await shot("home-compact", ".usage-card", 0.75);
  wc.debugger.detach();
  win.destroy();
  app.quit();
}
main().catch((error) => {
  console.error(error);
  app.exit(1);
});

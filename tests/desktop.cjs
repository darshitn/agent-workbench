'use strict';

const { app } = require('electron');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const pty = require('node-pty');
const { boot } = require('../app/main.cjs');
const { locateCodex, openRpc } = require('../app/codex.cjs');

const testArea = path.join(__dirname, '..', 'obj');
fs.mkdirSync(testArea, { recursive: true });
const scratch = fs.mkdtempSync(path.join(testArea, 'workbench-desktop-'));
const project = path.join(scratch, 'Sample project');
const other = path.join(scratch, 'Parallel project');
let pickedFolder = project;
fs.mkdirSync(other);
const root = path.join(scratch, 'local-data');
fs.mkdirSync(project);
const command = locateCodex();

async function wait(check, label, milliseconds = 12000) {
  const start = Date.now();
  while (Date.now() - start < milliseconds) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 80));
  }
  throw new Error('Timed out waiting for ' + label);
}

function writeRollout(home, folder, title = 'Keep the export file names.') {
  const location = path.join(home, 'sessions', '2026', '11', '21');
  fs.mkdirSync(location, { recursive: true });
  const id = randomUUID();
  const timestamp = '2026-11-21T12:00:00Z';
  const rows = [
    { type: 'session_meta', payload: { cwd: folder, id, instructions: 'b'.repeat(30000),
      timestamp, originator: 'codex_cli_rs', cli_version: '0.171.0', source: 'cli', model_provider: 'openai' } },
    { type: 'response_item', payload: { role: 'user', type: 'message', content: [{ type: 'input_text', text: title }] } },
    { type: 'response_item', payload: { role: 'assistant', type: 'message', content: [{ type: 'output_text', text: 'I fixed the export and left the build for next.' }] } }
  ];
  const file = path.join(location, 'rollout-2026-11-21T12-00-00-' + id + '.jsonl');
  fs.writeFileSync(file, rows.map(row => JSON.stringify({ timestamp, ...row })).join('\n') + '\n');
  return id;
}

async function run() {
  assert.ok(command, 'Install the official CLI before running the desktop smoke test.');
  const officialHome = path.join(scratch, 'official');
  fs.mkdirSync(officialHome);
  const nativeRpc = openRpc(command, officialHome);
  try {
    await nativeRpc.initialize();
    const result = await nativeRpc.request('account/read', { refreshToken: false });
    assert.equal(result.account, null, 'The official CLI must use its empty profile.');
    const login = await nativeRpc.request('account/login/start', { type: 'chatgpt' });
    assert.ok(login.loginId && new URL(login.authUrl).hostname.endsWith('openai.com'));
    await nativeRpc.request('account/login/cancel', { loginId: login.loginId });
  } finally { nativeRpc.close(); }

  const logins = new Map();
  const signed = new Set();
  const launched = [];
  const interceptedDeletes = new Map();
  const writes = [];
  let browser;
  let browserUnavailable = true;
  let reportedUsageRequests = 0;
  const shortReset = Math.floor(Date.now() / 1000) + 3600;
  const weeklyReset = shortReset + 3 * 86400;
  let reportsShortLimit = true;
  let copied;
  const skillUser = path.join(scratch, 'skill-user');
  const skillRoot = path.join(skillUser, '.agents', 'skills');
  const usageFile = path.join(scratch, 'agent-usage.json');
  const usageReset = new Date((weeklyReset + 3600) * 1000).toISOString();
  const writeAgentReport = used => fs.writeFileSync(usageFile, JSON.stringify({
    windows: [{ label: 'Plan credits', used_percent: used, resets_at: usageReset }]
  }));
  const updater = new EventEmitter();
  updater.checkForUpdates = async () => updater.emit('update-available', {
    version: '0.2.0', releaseNotes: 'Improved workspace startup.', releaseDate: '2026-11-22'
  });
  updater.downloadUpdate = async () => {
    updater.emit('download-progress', { percent: 60 });
    updater.emit('update-downloaded');
  };
  const win = await boot({
    root, skillRoot, updater, confirmUpdate: async () => ({ response: 1 }), show: false, cli: command,
    trashSkill: async target => fs.renameSync(target, path.join(scratch, 'recycled-skill')),
    pickDirectory: async () => ({ filePaths: [pickedFolder], canceled: false }),
    pickUsageFile: async () => ({ filePaths: [usageFile], canceled: false }),
    openBrowser: url => {
      if (browserUnavailable) throw new Error('Browser unavailable');
      browser = url;
    },
    writeClipboard: value => { copied = value; },
    rpc(_cli, home, event) {
      return {
        initialize: async () => {},
        async request(method, params) {
          const id = path.basename(home);
          if (method === 'account/read') return { account: signed.has(id) ? { type: 'chatgpt', planType: 'plus' } : null };
          if (method === 'account/usage/read') {
            reportedUsageRequests++;
            return { summary: { lifetimeTokens: 32450 }, dailyUsageBuckets: [{ startDate: new Date().toISOString().slice(0, 10), tokens: 1234 }] };
          }
          if (method === 'account/rateLimits/read') return {
            rateLimits: {
              limitId: 'codex',
              primary: reportsShortLimit ? { windowDurationMins: 300, usedPercent: 25, resetsAt: shortReset } : null,
              secondary: { windowDurationMins: 10080, usedPercent: 48, resetsAt: weeklyReset }
            }
          };
          if (method === 'account/login/start') {
            const loginId = randomUUID();
            logins.set(id, { loginId, event });
            return { loginId, authUrl: 'https://auth.openai.com/authorize?state=fixture' };
          }
          if (method === 'account/login/cancel') return { loginId: params.loginId, status: 'canceled' };
          if (method === 'thread/delete' && interceptedDeletes.has(params.threadId)) {
            if (interceptedDeletes.get(params.threadId) === 'unsupported') throw new Error('Unknown method thread/delete');
            return {};
          }
          if (method.startsWith('thread/')) {
            const real = openRpc(command, home);
            try {
              await real.initialize();
              return await real.request(method, params);
            } finally { real.close(); }
          }
          throw new Error('Unexpected RPC ' + method);
        },
        close() {}
      };
    },
    pty(executable, args, options) {
      launched.push({ executable, args, options });
      // Start the installed Codex binary for every new session. The miniature
      // saved fixture only exercises argument selection, not Codex transcript replay.
      const terminal = pty.spawn(executable, args[0] === 'resume' ? ['--no-daemon'] : args, options);
      const write = terminal.write.bind(terminal);
      terminal.write = data => { writes.push(data); write(data); };
      return terminal;
    }
  });
  win.webContents.on('render-process-gone', (_event, details) => { throw new Error(details.reason); });
  win.webContents.on('console-message', detail => {
    if (detail.level === 'error') console.error('Renderer: ' + detail.message);
  });
  const js = async script => {
    try { return await win.webContents.executeJavaScript(script); }
    catch (error) { throw new Error('Renderer expression failed: ' + script, { cause: error }); }
  };
  const click = selector => js('document.querySelector(' + JSON.stringify(selector) + ').click()');
  const bodyIncludes = text => js('document.body.innerText.includes(' + JSON.stringify(text) + ')');
  const terminalHas = raw => js('Array.from({length:terminal.buffer.active.length},(_,i)=>terminal.buffer.active.getLine(i).translateToString(true)).join("\\n").includes(' + JSON.stringify(raw) + ')');
  const visible = selector => js('Boolean(document.querySelector(' + JSON.stringify(selector) + ') && !document.querySelector(' + JSON.stringify(selector) + ').hidden)');
  const accept = async () => {
    await wait(() => js('document.getElementById("confirm").open'), 'confirmation');
    await click('#confirm-action');
  };

  await wait(() => bodyIncludes('Sign-in required'), 'account refresh');
  await click('#fullscreen');
  await wait(() => win.isFullScreen(), 'Windows fullscreen');
  await click('#fullscreen');
  await wait(() => !win.isFullScreen(), 'Windows fullscreen restore');
  await click('#add-project');
  await wait(() => js('Boolean(live && !live.exited)'), 'Codex PTY open');
  await wait(async () => await terminalHas('Codex') || await terminalHas('Log in'), 'official Codex terminal output', 20000);
  const startup = await js('window.workbench.bootstrap()');
  const first = startup.accounts[0].id;
  const firstProject = startup.projects[0].id;
  assert.ok(launched[0].args.includes('--no-daemon'));
  assert.equal(launched[0].options.cwd, project);
  assert.equal(launched[0].options.env.CODEX_HOME, path.join(root, 'profiles', first));

  await click('#accounts');
  await click('.account-detail [data-account-action="primary"]');
  await wait(() => bodyIncludes('Could not open the browser.'), 'profile-specific browser failure');
  browserUnavailable = false;
  await click('.sign-in-actions button:first-child');
  await wait(async () => browser && !await bodyIncludes('Could not open the browser.'), 'browser retry clears failure');
  fs.writeFileSync(path.join(testArea, 'account-sign-in-preview.png'), (await win.webContents.capturePage()).toPNG());
  await click('.sign-in-actions button:nth-child(2)');
  await wait(() => copied, 'clipboard action');
  assert.equal(copied, browser);
  const firstLogin = logins.get(first);
  signed.add(first);
  firstLogin.event('account/login/completed', { loginId: firstLogin.loginId, success: true });
  await wait(async () => await bodyIncludes('25% used') && await bodyIncludes('48% used'), 'short and weekly rates');
  assert.equal(await js('document.querySelector("#accounts-panel .limit-heading > span").textContent'), '5-hour');
  reportsShortLimit = false;
  await js('state.statuses[live.accountId].refreshedAt=0;window.dispatchEvent(new Event("focus"))');
  await wait(() => js('document.querySelectorAll("#accounts-panel .account-detail:first-child .limit-meter").length===1'), 'stale active account quota refreshes on focus');
  reportsShortLimit = true;
  await click('#settings-refresh-limits');
  await wait(() => bodyIncludes('25% used'), 'manual refresh still available');

  await js('document.querySelector("#account-name").value="Codex 2";document.querySelector("#add-account").requestSubmit()');
  await wait(() => js('document.querySelectorAll(".account-detail").length===2'), 'second profile');
  const second = (await js('window.workbench.bootstrap()')).accounts[1].id;
  await click('.account-detail:nth-child(2) [data-account-action="primary"]');
  await wait(() => bodyIncludes('Cancel sign-in'), 'second sign-in session');
  const signInWindowSize = win.getSize();
  win.setSize(775, 650);
  await wait(() => js('innerWidth < 800'), 'narrow account layout');
  assert.equal(await js('(() => { const dialog = document.querySelector("#preferences"); return dialog.scrollWidth <= dialog.clientWidth; })()'), true);
  await js('document.querySelector(".account-sign-in").scrollIntoView({ block: "nearest" })');
  await wait(() => js(`(() => {
    const dialog = document.querySelector('#preferences').getBoundingClientRect();
    const actions = document.querySelector('.sign-in-actions').getBoundingClientRect();
    return actions.top >= dialog.top && actions.bottom <= dialog.bottom;
  })()`), 'browser controls in view at narrow size');
  await js('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
  fs.writeFileSync(path.join(testArea, 'account-sign-in-narrow.png'), (await win.webContents.capturePage()).toPNG());
  win.setSize(...signInWindowSize);
  await click('.sign-in-actions button:nth-child(3)');
  await wait(() => bodyIncludes('Sign-in canceled.'), 'cancel browser login');
  await click('[data-panel="display-panel"]');
  await js('const size=document.querySelector("#font-size");size.value=17;size.dispatchEvent(new Event("change"));');
  await wait(() => js('terminal.options.fontSize===17'), 'terminal font size');
  await js('const mode=document.querySelector("#usage-mode");mode.value="remaining";mode.dispatchEvent(new Event("change"));');
  await wait(() => js('document.querySelector("#profiles").innerText.includes("52% remaining")'), 'weekly remaining usage display');
  await click('[data-panel="runtime-panel"]');
  await click('#check-sandbox');
  await wait(() => bodyIncludes('Windows sandbox ran a read-only test successfully.'), 'sandbox diagnostic');
  await click('[data-dismiss="preferences"]');
  const workspaceLimit = await js('document.querySelector("#profiles .profile-card").innerText');
  assert.match(workspaceLimit, /Weekly.*52% remaining/s);
  assert.match(workspaceLimit, /5-hour.*75% remaining/s);
  const resetTimes = [shortReset, weeklyReset].map(reset => new Date(reset * 1000).toISOString());
  const displayedResets = selector => js('Array.from(document.querySelectorAll(' +
    JSON.stringify(selector + ' .profile-card:first-child .limit-heading .limit-reset time') +
    ')).filter(time => time.getClientRects().length).map(time => time.dateTime)');
  assert.deepEqual(await displayedResets('#profiles'), resetTimes);
  assert.equal(await js('Boolean(document.getElementById("models"))'), false);

  const firstCardId = () => js('document.querySelector("#profiles .profile-card").dataset.accountId');
  const liveBeforeMove = await js('live.id');
  await js(`(() => {
    const [target, source] = document.querySelectorAll('#profiles .profile-card');
    const rect = target.getBoundingClientRect();
    const dataTransfer = new DataTransfer();
    const options = { dataTransfer, bubbles: true, cancelable: true, clientX: rect.left + 45, clientY: rect.top + 30 };
    source.dispatchEvent(new DragEvent('dragstart', options));
    target.dispatchEvent(new DragEvent('dragover', options));
    target.dispatchEvent(new DragEvent('drop', options));
  })()`);
  await wait(async () => (await firstCardId()) === second, 'dragged Codex 2 before Codex 1');
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'workspace.json'), 'utf8')).profileOrder[0], second);
  assert.equal(await js('accountIdFor(null)'), first, 'card order leaves the default launch account intact');
  assert.equal(await js('live.id'), liveBeforeMove);
  await js(`document.querySelector('#profiles .profile-card').dispatchEvent(new KeyboardEvent('keydown', {
    key: 'ArrowRight', altKey: true, bubbles: true, cancelable: true
  }))`);
  await wait(async () => (await firstCardId()) === first, 'keyboard card reorder');
  assert.equal(await js('document.activeElement.dataset.accountId'), second);

  const id = writeRollout(path.join(root, 'profiles', first), project);
  await click('#history');
  await wait(() => bodyIncludes('Keep the export file names.'), 'saved session list');
  await js('const search = document.querySelector("#saved-search"); search.value = "no matching title"; search.dispatchEvent(new Event("input"))');
  await wait(() => bodyIncludes('No matching chats.'), 'title filter hides unmatched sessions');
  await js('search.value = "export"; search.dispatchEvent(new Event("input"))');
  await click('.saved-row');
  await wait(() => visible('#saved-resume'), 'session preview');
  await wait(() => js('document.querySelector(".saved-message")?.innerText.includes("Keep the export file names.")'), 'conversation excerpt rendered');
  fs.writeFileSync(path.join(testArea, 'saved-sessions-preview.png'), (await win.webContents.capturePage()).toPNG());
  await click('#saved-resume');
  await wait(() => js('live?.resumed===true'), 'resume selected session');
  assert.deepEqual(launched.at(-1).args, ['resume', id, '--no-daemon', '-c', 'features.prefer_mxc=true']);
  const resumedTerminal = await js('live.id');
  const launchCount = launched.length;
  await click('#home');
  await click('[data-workspace-id="' + firstProject + '"] .project-item-name');
  await wait(() => js('live?.id===' + JSON.stringify(resumedTerminal) + ' && !showingHome'), 'project click returns to its running workspace');
  await js('openSavedChat({workspace:activeProject(),chat:{account:accountFor(live.accountId),id:live.threadId}})');
  assert.equal(await js('live.id'), resumedTerminal);
  assert.equal(launched.length, launchCount);

  pickedFolder = other;
  await click('#add-project');
  await wait(() => js('window.workbench.listTerminals().then(s=>new Set(s.map(item=>item.projectId)).size===2)'), 'second project with first terminal still running');
  const secondProject = (await js('window.workbench.bootstrap()')).selectedProject;
  const parallelCodex = await js('live.id');
  await click('#shell');
  await wait(() => js('Boolean(activeShell())'), 'parallel PowerShell dock');
  assert.equal(await js('live.id'), parallelCodex);
  assert.equal(launched.at(-1).options.cwd, other);
  assert.deepEqual(await displayedResets('#profiles'), resetTimes);
  const parallelId = await js('activeShell().id');
  await click('#shell');
  assert.equal(await js('document.querySelector("#shell-dock").hidden'), true);
  await click('#shell');
  assert.equal(await js('activeShell().id'), parallelId);
  await click('#home');
  await click('#home-refresh');
  await wait(() => bodyIncludes('32.5K'), 'compact profile token usage');
  assert.deepEqual(await displayedResets('#home-profiles'), resetTimes);
  assert.ok(await bodyIncludes('1.2K'));
  await js('document.querySelector(".token-column:last-child").dispatchEvent(new PointerEvent("pointerenter"))');
  assert.match(await js('document.querySelector(".token-tooltip:not([hidden])").textContent'), / · 1\.2K tokens$/);
  await js('document.querySelector(".token-column:last-child").dispatchEvent(new PointerEvent("pointerleave"))');
  assert.equal(await js('document.querySelector(".token-tooltip").hidden'), true);
  const countBeforeFocus = reportedUsageRequests;
  await js('tokenReports.get(homeAccount()).checkedAt=0;window.dispatchEvent(new Event("focus"))');
  await wait(() => reportedUsageRequests > countBeforeFocus, 'stale usage refreshed on focus');
  assert.equal(await js('document.querySelectorAll("#running-projects button").length'), 2);
  await js('const period=document.querySelector("#usage-period");period.value="30";period.dispatchEvent(new Event("change"))');
  assert.equal(await js('document.querySelectorAll(".token-column").length'), 30);
  fs.writeFileSync(path.join(testArea, 'home-usage-preview.png'), (await win.webContents.capturePage()).toPNG());
  reportsShortLimit = false;
  await wait(() => js('!document.querySelector("#home-refresh").disabled'), 'Home refresh ready');
  await click('#home-refresh');
  await wait(() => js('document.querySelectorAll("#home-profiles .profile-card:first-child .limit-meter").length === 1'), 'weekly-only account on Home');
  assert.deepEqual(await displayedResets('#home-profiles'), [resetTimes[1]]);
  const secondSessions = path.join(root, 'profiles', second, 'sessions');
  fs.mkdirSync(secondSessions, { recursive: true });
  fs.writeFileSync(path.join(secondSessions, 'rollout-combined-usage.jsonl'), JSON.stringify({
    timestamp: new Date().toISOString(), type: 'event_msg',
    payload: { type: 'token_count', info: { total_token_usage: { total_tokens: 2000 } } }
  }));
  await js('const usageScope = document.querySelector("#usage-account"); usageScope.value = "all"; usageScope.dispatchEvent(new Event("change"))');
  await wait(() => bodyIncludes('Codex reports and local records'), 'combined scope loads the second profile');
  assert.equal(await js('document.querySelector("#usage-period-total strong").textContent'), '3.2K');
  assert.deepEqual(await js('Array.from(document.querySelectorAll(".token-stat-coverage")).map(n=>n.textContent)'), [
    '2 of 2 profiles reporting', '1 of 2 profiles reporting'
  ]);
  await js('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  fs.writeFileSync(path.join(testArea, 'home-usage-preview.png'), (await win.webContents.capturePage()).toPNG());
  const usageWindowSize = win.getSize();
  win.setSize(820, 680);
  await wait(() => js('matchMedia("(max-width: 940px)").matches'), 'narrow usage layout');
  assert.ok(await js('document.querySelector(".usage-summary").getBoundingClientRect().top >= document.querySelector(".usage-main").getBoundingClientRect().bottom'));
  await js('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  fs.writeFileSync(path.join(testArea, 'home-usage-narrow.png'), (await win.webContents.capturePage()).toPNG());
  win.setSize(...usageWindowSize);
  await click('[aria-label="View usage for Codex 1"]');
  assert.equal(await js('document.querySelector("#usage-period-total strong").textContent'), '1.2K');
  await js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Tab",ctrlKey:true,shiftKey:true,bubbles:true,cancelable:true}))');
  await wait(() => js('live?.projectId===' + JSON.stringify(firstProject)), 'keyboard switch restored first project without restart');
  assert.deepEqual(await displayedResets('#profiles'), [resetTimes[1]]);
  assert.equal(await js('document.querySelector("#profiles .profile-card").innerText.includes("5-hour")'), false);
  await click('#history');
  await wait(() => visible('.saved-row'), 'continuable saved chat');
  await click('.saved-row');
  await wait(() => visible('.continue-account'), 'history continuation picker');
  await js('const next=document.querySelector(".continue-account");next.value=' + JSON.stringify(second) + ';next.dispatchEvent(new Event("change"))');
  await wait(() => visible('#saved-continue'), 'editable handoff ready');
  await js('document.querySelector("#saved-handoff-text").value += "\\nEdited handoff context."');
  await click('#saved-continue');
  await accept();
  await js('window.workbench.writeTerminal(' + JSON.stringify(parallelId) + ',"Write-Output BACKGROUND_OK\\r")');
  const shellHas = (id, text) => js('(() => {const buffer = sessions.get(' + JSON.stringify(id) + ').terminal.buffer.active;' +
    'return Array.from({length:buffer.length},(_,i)=>buffer.getLine(i).translateToString(true).trim()).includes(' + JSON.stringify(text) + ');})()');
  await wait(() => shellHas(parallelId, 'BACKGROUND_OK'), 'background terminal output buffered');
  await wait(() => js('live?.handoff===true'), 'account handoff');
  assert.equal(launched.at(-1).options.env.CODEX_HOME, path.join(root, 'profiles', second));
  assert.equal(launched.at(-1).args[0], '--no-daemon');
  assert.ok(launched.at(-1).args.some(argument => /developer_instructions=.*\.md/.test(argument)));
  const handoffs = fs.readdirSync(path.join(project, '.agent-workbench', 'handoffs')).filter(name => name.endsWith('.md'));
  assert.equal(handoffs.length, 1);
  assert.match(fs.readFileSync(path.join(project, '.agent-workbench', 'handoffs', handoffs[0]), 'utf8'), /I fixed the export/);
  assert.match(fs.readFileSync(path.join(project, '.agent-workbench', 'handoffs', handoffs[0]), 'utf8'), /Edited handoff context/);
  assert.equal(fs.existsSync(path.join(root, 'handoffs')), false);
  assert.equal(await visible('#handoff'), true);
  await click('#view-context');
  await wait(() => js('document.getElementById("context-dialog").open'), 'carried context visible');
  assert.ok(await bodyIncludes('Keep the export file names.'));
  await click('[data-dismiss="context-dialog"]');
  await click('[aria-label="Select Codex 1"]');
  await accept();
  await wait(() => js('live?.resumed===true && live.accountId===' + JSON.stringify(first)), 'original account restored its chat');
  assert.deepEqual(launched.at(-1).args.slice(0, 2), ['resume', id]);
  await click('[aria-label="Select Codex 2"]');
  await accept();
  await wait(() => js('live?.handoff===true && live.accountId===' + JSON.stringify(second)), 'pending context survives switching back');

  const codexBeforeShell = await js('live.id');
  await click('#shell');
  await wait(() => js('Boolean(activeShell())'), 'PowerShell');
  const shellId = await js('activeShell().id');
  await click('#accounts');
  await click('#agent-create > summary');
  await click('#agent-presets button:last-child');
  const windowsPowerShell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const customArgs = ['-NoLogo', '-NoProfile', '-NoExit', '-Command', "Write-Output ('CUSTOM_' + 'CLI_READY')"];
  await js('document.querySelector("#agent-command").value = ' + JSON.stringify(windowsPowerShell) +
    '; document.querySelector("#agent-args").value = ' + JSON.stringify(customArgs.join('\n')) +
    '; document.querySelector("#add-account").requestSubmit()');
  await wait(() => bodyIncludes('Agent profile added.'), 'custom profile added');
  const external = (await js('window.workbench.bootstrap()')).accounts.find(account => account.provider === 'custom');
  const activateAgentAction = label => js(`Array.from(document.querySelectorAll('#account-settings .account-detail:last-child button'))
    .find(button => button.textContent === ${JSON.stringify(label)}).click()`);
  writeAgentReport(37);
  await click('#account-settings .account-detail:last-child .account-management summary');
  await activateAgentAction('Link usage file');
  await wait(() => js('document.querySelector("#account-settings .account-detail:last-child .limit-meter")?.value === 63'), 'linked usage in settings');
  assert.equal(await js('document.querySelector("#profiles .profile-card:last-child .limit-meter").value'), 63);
  await click('[data-dismiss="preferences"]');
  const extraProfiles = await js(`(async () => {
    const ids = [];
    for (const provider of ['claude', 'qoder', 'antigravity']) {
      const added = await window.workbench.addAccount({ provider, name: agentCatalog[provider].name });
      ids.push(added.id);
      update(added.state);
    }
    return ids;
  })()`);
  const cardsFit = rail => js(`Array.from(document.querySelectorAll('${rail} .profile-card')).every(card => {
    const bounds = card.getBoundingClientRect();
    return bounds.width >= 295 && Array.from(card.querySelectorAll('.limit-meter, .limit-percentage')).every(item => {
      const rect = item.getBoundingClientRect();
      return rect.left >= bounds.left && rect.right <= bounds.right;
    });
  })`);
  const wheel = (rail, deltaY, options = {}, heading = false) => js(`(() => {
    const row = document.querySelector(${JSON.stringify(rail)});
    const event = new WheelEvent('wheel', ${JSON.stringify({ deltaY, bubbles: true, cancelable: true, ...options })});
    const target = ${heading} ? row.previousElementSibling : row.querySelector('.profile-card');
    target.dispatchEvent(event);
    return { left: row.scrollLeft, handled: event.defaultPrevented };
  })()`);
  async function checkProfileScroll(rail) {
    assert.equal(await js(`document.querySelector('${rail}').previousElementSibling.querySelectorAll('button').length`), 0);
    assert.deepEqual(await wheel(rail, -120), { left: 0, handled: false });
    assert.deepEqual(await wheel(rail, 120, { deltaX: 150 }), { left: 0, handled: false });
    assert.deepEqual(await wheel(rail, 120, { ctrlKey: true }), { left: 0, handled: false });
    assert.deepEqual(await wheel(rail, 120), { left: 120, handled: true });
    assert.deepEqual(await wheel(rail, -120, {}, true), { left: 0, handled: true });
    const edge = await wheel(rail, 10000);
    assert.ok(edge.left > 120 && edge.handled);
    assert.deepEqual(await wheel(rail, 120), { left: edge.left, handled: false });
    assert.deepEqual(await wheel(rail, -10000), { left: 0, handled: true });
  }
  assert.ok(await cardsFit('#profiles'));
  await checkProfileScroll('#profiles');
  fs.writeFileSync(path.join(testArea, 'workspace-agent-rail.png'), (await win.webContents.capturePage()).toPNG());
  await click('#home');
  const homeAgent = '#home-profiles [data-account-id="' + external.id + '"]';
  const homeAgentQuery = suffix => 'document.querySelector(' + JSON.stringify(homeAgent + suffix) + ')';
  assert.equal(await js(homeAgentQuery(' time') + '.dateTime'), usageReset);
  assert.equal(await js('document.querySelectorAll("#home-profiles .profile-card").length'), 6);
  assert.equal(await js('document.querySelectorAll("#home-profiles img, #home-profiles svg").length'), 0);
  assert.equal(await js('getComputedStyle(document.querySelector("#home-profiles")).scrollbarWidth'), 'none');
  assert.ok(await cardsFit('#home-profiles'));
  await checkProfileScroll('#home-profiles');
  fs.writeFileSync(path.join(testArea, 'home-agent-rail.png'), (await win.webContents.capturePage()).toPNG());
  await js(`(async () => {
    for (const profileId of ${JSON.stringify(extraProfiles)}) update(await window.workbench.removeAccount(profileId));
  })()`);
  writeAgentReport(56);
  await wait(() => js('!document.querySelector("#home-refresh").disabled'), 'Home refresh ready for agent report');
  await click('#home-refresh');
  await wait(() => js(homeAgentQuery(' .limit-meter') + '?.value === 44'), 'refreshed agent quota on Home');
  fs.writeFileSync(usageFile, '{');
  await js('refreshAccounts()');
  assert.equal(await js('Boolean(' + homeAgentQuery(' .limit-meter') + ')'), false);
  await click('#home-accounts');
  assert.equal(await js('document.querySelector("#account-settings .account-detail:last-child .account-management").open'), true);
  await activateAgentAction('Unlink usage file');
  await wait(() => js('!state.accounts.find(account => account.id === ' + JSON.stringify(external.id) + ').usageFile && !' + homeAgentQuery(' .limit-list')), 'unlinked usage hidden');
  assert.ok(fs.existsSync(usageFile));
  await js('focusProject(state.selectedProject)');
  await click('#account-settings .account-detail:last-child [data-account-action="primary"]');
  await wait(() => js('live?.kind === "agent" && !document.querySelector("#preferences").open'), 'custom agent profile launched');
  let customId = await js('live.id');
  assert.ok((await js('window.workbench.listTerminals()')).some(item => item.id === codexBeforeShell));
  assert.equal(launched.at(-1).options.cwd, project);
  assert.deepEqual(launched.at(-1).args, customArgs);
  await wait(() => shellHas(customId, 'CUSTOM_CLI_READY'), 'custom CLI receives its arguments');
  await click('#close-terminal');
  await accept();
  await wait(() => js('!live && document.querySelector("#empty-action").textContent === "Open terminal"'), 'selected agent can be reopened');
  await js('showHome()');
  assert.ok(await js('Array.from(document.querySelectorAll(".running-project")).some(row => row.textContent.includes("Codex 2"))'));
  await js('openProject(state.selectedProject)');
  await wait(() => js('live?.kind === "agent"'), 'project reopens its selected external agent');
  assert.notEqual(await js('live.id'), customId);
  customId = await js('live.id');
  await click('[aria-label="Select Codex 2"]');
  await wait(() => js('live?.id === ' + JSON.stringify(codexBeforeShell)), 'switching back preserves the Codex terminal');
  assert.equal(await js('activeShell().id'), shellId);
  assert.ok((await js('window.workbench.listTerminals()')).some(item => item.id === customId));
  await click('#accounts');
  await activateAgentAction('Remove');
  await accept();
  await wait(() => js('!state.accounts.some(account => account.id === ' + JSON.stringify(external.id) + ')'), 'custom profile removed');
  const fixtureBin = path.join(scratch, 'fixture-bin');
  fs.mkdirSync(fixtureBin);
  fs.writeFileSync(path.join(fixtureBin, 'hermes.cmd'), '@echo off\r\n' +
    'if "%~1 %~2"=="usage --json" echo {"windows":[{"label":"Weekly","used_percent":25}]}\r\n');
  const originalSearchPath = process.env.PATH;
  process.env.PATH = fixtureBin + path.delimiter + originalSearchPath;
  try {
    await click('#agent-create > summary');
    await js('Array.from(document.querySelectorAll("#agent-presets button")).find(button => button.textContent === "Hermes Agent").click()');
    await js('document.querySelector("#add-account").requestSubmit()');
    await wait(() => js('document.querySelector("#account-settings .account-detail:last-child .limit-meter")?.value === 75'), 'Hermes quota fetched on profile creation');
    await click('#account-settings .account-detail:last-child .account-management summary');
    await activateAgentAction('Remove');
    await accept();
    await wait(() => js('!state.accounts.some(account => account.provider === "hermes")'), 'Hermes fixture removed');
  } finally { process.env.PATH = originalSearchPath; }
  await click('[data-dismiss="preferences"]');
  await click('#shell-new');
  await wait(() => js('document.querySelectorAll(".shell-tab").length === 2'), 'second shell tab');
  fs.writeFileSync(path.join(testArea, 'powershell-panel-preview.png'), (await win.webContents.capturePage()).toPNG());
  const addedShell = await js('activeShell().id');
  assert.notEqual(addedShell, shellId);
  await click('#shell-close');
  await accept();
  await wait(() => js('activeShell()?.id === ' + JSON.stringify(shellId)), 'closing second tab restores first');
  assert.ok((await js('window.workbench.listTerminals()')).every(item => item.id !== addedShell));
  assert.equal(await js('live.id'), codexBeforeShell);
  await js('window.workbench.writeTerminal(activeShell().id,"Write-Output WORKBENCH_PTY_OK\\r")');
  await wait(() => shellHas(shellId, 'WORKBENCH_PTY_OK'), 'native PTY command output');
  const key = (code, shiftKey = false) => js('activeShell().terminal.textarea.dispatchEvent(new KeyboardEvent("keydown", ' +
    JSON.stringify({ key: code.at(-1).toLowerCase(), code, shiftKey, ctrlKey: true, bubbles: true, cancelable: true }) + '))');
  const interrupts = () => writes.filter(data => data === '\x03').length;
  const originalInterrupts = interrupts();
  await js('activeShell().terminal.focus()');
  await js('window.workbench.writeTerminal(activeShell().id,"WORKBENCH_INPUT_ONLY")');
  await wait(() => shellHas(shellId, 'WORKBENCH_INPUT_ONLY'), 'editable shell input');
  await key('KeyA');
  await key('KeyC');
  await wait(() => copied === 'WORKBENCH_INPUT_ONLY', 'Ctrl+A and Ctrl+C copied only editable input');
  await js('window.workbench.writeTerminal(activeShell().id,"\\u001b")');
  await js('activeShell().terminal.clearSelection()');
  await key('KeyC');
  await key('KeyC');
  await new Promise(resolve => setTimeout(resolve, 150));
  assert.equal(interrupts(), originalInterrupts);
  await key('KeyX', true);
  await wait(() => interrupts() === originalInterrupts + 1, 'Ctrl+Shift+X sent the interrupt');
  await click('#interrupt-terminal');
  await wait(() => interrupts() === originalInterrupts + 2, 'Interrupt button sent the interrupt');
  // ConPTY can flush queued input while PowerShell handles Ctrl+C. Verify that
  // a new command actually runs before exercising the shell's exit behavior.
  let nextProbe = 0;
  await wait(async () => {
    if (await shellHas(shellId, 'WORKBENCH_INTERRUPT_READY')) return true;
    if (Date.now() >= nextProbe) {
      nextProbe = Date.now() + 500;
      await js(`window.workbench.writeTerminal(activeShell().id, "Write-Output ('WORKBENCH_' + 'INTERRUPT_READY')\\r")`);
    }
    return false;
  }, 'PowerShell accepts commands after interrupt');
  await js('window.workbench.writeTerminal(activeShell().id,"exit\\r")');
  await wait(() => js('activeShell()?.exited===true'), 'shell exit feedback');
  await click('#shell-hide');
  await click('#new-session');
  await wait(() => js('document.querySelector("#confirm").open || live?.kind === "new"'), 'new Codex action started');
  if (await js('document.querySelector("#confirm").open')) await accept();
  await wait(() => js('live?.kind==="new" && !live.exited'), 'new Codex session');
  await wait(async () => await terminalHas('Codex') || await terminalHas('Log in'), 'final native terminal');
  const output = path.join(__dirname, '..', 'obj');
  fs.mkdirSync(output, { recursive: true });
  assert.equal(await js('getComputedStyle(terminal.element.querySelector(".xterm-viewport")).backgroundColor'), 'rgba(0, 0, 0, 0)');
  fs.writeFileSync(path.join(output, 'workspace-preview.png'), (await win.webContents.capturePage()).toPNG());
  const width = await js('document.getElementById("project-workspace").clientWidth');
  await click('#toggle-sidebar');
  await wait(() => js('document.getElementById("project-sidebar").hidden'), 'sidebar collapsed');
  assert.ok(await js('document.getElementById("project-workspace").clientWidth') > width + 100);
  assert.equal((await js('window.workbench.bootstrap()')).settings.sidebarCollapsed, true);
  fs.writeFileSync(path.join(output, 'workspace-expanded.png'), (await win.webContents.capturePage()).toPNG());
  await click('#toggle-sidebar');
  await wait(() => visible('#project-sidebar'), 'sidebar reopened');
  win.setSize(770, 580);
  await wait(() => js('innerWidth <= 790'), 'narrow window');
  await wait(() => js('document.querySelector(".xterm-screen").clientHeight <= document.querySelector("#terminal-mount").clientHeight'), 'terminal rows fit inside the viewport');
  await new Promise(resolve => setTimeout(resolve, 400));
  fs.writeFileSync(path.join(output, 'workspace-narrow.png'), (await win.webContents.capturePage()).toPNG());

  await click('#accounts');
  await click('.account-detail:nth-child(2) .row button:last-child');
  await accept();
  await wait(() => js('document.querySelectorAll(".account-detail").length===1'), 'account removal');
  assert.ok((await js('window.workbench.listTerminals()')).every(item => item.accountId !== second));
  const saved = JSON.parse(fs.readFileSync(path.join(root, 'workspace.json'), 'utf8'));
  assert.equal(saved.settings.usage, 'remaining');
  assert.equal(saved.settings.fontSize, 17);
  assert.equal(saved.projects.length, 2);
  assert.equal(saved.accounts.length, 1);
  assert.ok((await js('window.workbench.listTerminals()')).some(item => item.id === parallelId));
  await win.webContents.reload();
  await wait(async () => {
    try { return await js('typeof views !== "undefined" && views.has(' + JSON.stringify(secondProject) + ')'); }
    catch { return false; }
  }, 'background project reconnected after reload');
  const rightClick = selector => js('document.querySelector(' + JSON.stringify(selector) +
    ').dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,clientX:190,clientY:160}))');
  const menuClick = label => js('Array.from(document.querySelectorAll("#chat-menu button")).find(item=>item.textContent===' +
    JSON.stringify(label) + ').click()');
  await rightClick('[data-workspace-id="' + secondProject + '"] .project');
  await menuClick('Open workspace');
  await wait(() => js('live?.id===' + JSON.stringify(parallelCodex)), 'original parallel Codex restored');
  await click('#shell');
  assert.equal(await js('activeShell().id'), parallelId);
  await wait(() => shellHas(parallelId, 'BACKGROUND_OK'), 'parallel scrollback restored');
  await click('#shell-hide');
  win.setSize(1180, 860);
  await wait(() => js('innerWidth >= 1160'), 'window widened before resizing');
  const sidebarWidth = () => js('document.querySelector("#project-sidebar").getBoundingClientRect().width');
  const sidebarStart = await sidebarWidth();
  const separator = await js('(() => { const box = document.querySelector("#sidebar-resize").getBoundingClientRect();' +
    ' return {x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2)}; })()');
  win.showInactive();
  win.webContents.sendInputEvent({ type: 'mouseMove', ...separator });
  win.webContents.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...separator });
  await wait(() => js('document.body.classList.contains("sidebar-resizing")'), 'sidebar drag started');
  const dragged = { ...separator, x: separator.x + 96 };
  win.webContents.sendInputEvent({ type: 'mouseMove', button: 'left', modifiers: ['leftButtonDown'], ...dragged });
  await wait(async () => await sidebarWidth() === sidebarStart + 96, 'sidebar grows during drag');
  win.webContents.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...dragged });
  await wait(async () => (await js('window.workbench.bootstrap()')).settings.sidebarWidth === sidebarStart + 96, 'dragged width saved');
  await js('document.querySelector("#sidebar-resize").dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowLeft",bubbles:true,cancelable:true}))');
  const recordedWidth = sidebarStart + 80;
  await wait(async () => (await js('window.workbench.bootstrap()')).settings.sidebarWidth === recordedWidth, 'separator keyboard resize saved');
  await click('#settings');
  await click('[data-panel="shortcut-panel"]');
  const chord = (key, modifiers = {}) => js('document.activeElement.dispatchEvent(new KeyboardEvent("keydown", ' +
    JSON.stringify({ key, bubbles: true, cancelable: true, ...modifiers }) + '))');
  await click('[data-binding="general"]');
  await chord('j', { ctrlKey: true, altKey: true });
  await wait(() => js('document.querySelector(\'[data-binding="general"]\').textContent==="Ctrl+Alt+J"'), 'custom shortcut displayed');
  await click('[data-binding="sidebar"]');
  await chord('j', { ctrlKey: true, altKey: true });
  await wait(() => bodyIncludes('already used for Open General'), 'duplicate shortcut rejected');
  const capture = async filename => {
    await js('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    fs.writeFileSync(path.join(output, filename), (await win.webContents.capturePage()).toPNG());
  };
  await capture('shortcuts-preview.png');
  await click('[data-dismiss="preferences"]');
  await chord('j', { ctrlKey: true, altKey: true });
  await wait(() => js('live?.projectId===state.general?.id && state.general?.general'), 'custom shortcut opens General');
  const general = (await js('window.workbench.bootstrap()')).general;
  assert.equal(general.folder, path.join(root, 'general'));
  assert.equal(launched.at(-1).options.cwd, general.folder);
  assert.equal((await js('window.workbench.bootstrap()')).projects.length, 2);
  assert.ok((await js('window.workbench.listTerminals()')).some(item => item.id === parallelId));

  await click('#toggle-projects');
  assert.equal(await js('document.querySelector("#projects").hidden'), true);
  await click('#toggle-projects');
  assert.equal(await js('document.querySelector("#projects").hidden'), false);
  const sample = '[data-workspace-id="' + firstProject + '"]';
  assert.equal(await js('document.querySelector(".sidebar-chats-toggle, .running-mark")'), null);
  const clickFolderName = () => click(sample + ' .project-item-name');
  await clickFolderName();
  await wait(() => js('live?.projectId===' + JSON.stringify(firstProject)), 'project name restores its workspace');
  await wait(() => visible('#chats-' + firstProject + ' .chat-row'), 'project chats visible');
  await click(sample + ' .project-disclosure');
  assert.equal(await visible('#chats-' + firstProject), false);
  await click(sample + ' .project-disclosure');
  assert.equal(await visible('#chats-' + firstProject), true);
  await capture('project-chat-tree.png');
  const generalChat = writeRollout(path.join(root, 'profiles', first), general.folder);
  await js('refreshSidebarChats(state.general.id)');
  await rightClick(sample + ' .project');
  assert.deepEqual(await js('Array.from(document.querySelectorAll("#chat-menu button")).map(b=>b.textContent)'),
    ['Pin', 'Edit', 'Section', 'Open workspace', 'New chat', 'Remove project']);
  assert.equal(await js('document.querySelectorAll("#chat-menu button svg").length'), 6);
  await capture('project-menu-preview.png');
  await menuClick('Pin');
  await wait(() => bodyIncludes('Pinned'), 'project moves to Pinned');
  await rightClick(sample + ' .project');
  await menuClick('Edit');
  await js('document.querySelector("#project-edit-name").value="Export tools";document.querySelector("#project-edit-form").requestSubmit()');
  await wait(() => bodyIncludes('Export tools'), 'project display name is editable');
  await rightClick(sample + ' .project');
  await menuClick('Section');
  assert.equal(await js('document.activeElement.id'), 'project-edit-section');
  await js('document.querySelector("#project-edit-section").value="Development";document.querySelector("#project-edit-form").requestSubmit()');
  await wait(() => js('state.projects.some(project=>project.section==="Development")'), 'project section saved');
  await rightClick(sample + ' .project');
  await menuClick('Unpin');
  await wait(() => bodyIncludes('Development'), 'unpinned project returns to its section');
  await js('document.querySelector(' + JSON.stringify(sample + ' .project') + ').focus()');
  assert.notEqual(await js('getComputedStyle(document.querySelector(' + JSON.stringify(sample + ' .project-compose') + ')).display'), 'none');
  assert.equal(await js('document.querySelectorAll("#history svg, #new-session svg, #shell svg").length'), 3);
  const sampleRunning = (await js('window.workbench.listTerminals()')).some(item => item.projectId === firstProject);
  await click(sample + ' .project-compose');
  if (sampleRunning) await accept();
  await wait(() => js('live?.kind==="new" && live.projectId===' + JSON.stringify(firstProject)), 'project compose opens a fresh Codex terminal');
  assert.equal(launched.at(-1).options.cwd, project);
  assert.ok((await js('window.workbench.listTerminals()')).some(item => item.id === parallelId));
  await rightClick('#general-section .project');
  await menuClick('Open workspace');
  await wait(() => js('live?.projectId===state.general.id'), 'General terminal retained');
  await rightClick('#general-section .chat-row');
  await menuClick('Pin');
  await wait(() => visible('#general-section [aria-pressed="true"].chat-quick-pin'), 'chat pinned');
  assert.equal(await js('document.querySelectorAll("#general-section .chat-quick-pin svg, #general-section .chat-more svg").length'), 2);
  await rightClick('#general-section .chat-row');
  await menuClick('Mark as unread');
  await wait(() => visible('#general-section .chat-unread'), 'chat unread marker');
  await rightClick('#general-section .chat-row');
  await menuClick('Rename');
  await js('document.querySelector("#chat-name-input").value="General export"; document.querySelector("#chat-rename-form").requestSubmit()');
  await wait(() => js('document.querySelector("#general-section .chat-label")?.textContent==="General export"'), 'native rename');
  await rightClick('#general-section .chat-row');
  assert.equal(await js('document.querySelector("#chat-menu").hidden'), false);
  assert.equal(await js('document.querySelector("#chat-menu").textContent.includes("Archive")'), false);
  await capture('general-chats-preview.png');
  await menuClick('Copy session ID');
  await wait(() => copied === generalChat, 'copy chat session ID');
  await rightClick('#general-section .chat-row');
  await menuClick('Start a separate chat from here');
  await accept();
  await wait(() => js('live?.resumed===true && live.projectId===state.general.id'), 'native fork opened');
  assert.notEqual(launched.at(-1).args[1], generalChat);
  const forkId = launched.at(-1).args[1];
  await rightClick('#general-section .chat-row');
  await menuClick('Permanently delete');
  await wait(() => js('document.getElementById("delete-chat").open'), 'delete confirmation while terminal is running');
  assert.ok(await bodyIncludes('also close the account'));
  await click('#delete-chat-cancel');
  await wait(() => js('!document.getElementById("delete-chat").open'), 'delete canceled');
  assert.ok((await js('window.workbench.listTerminals()')).some(item => item.projectId === general.id));

  await click('#history');
  const chooseSaved = async title => {
    await wait(() => js('!savedLoad'), 'saved history finished loading');
    await wait(() => js('Array.from(document.querySelectorAll(".saved-row")).some(row=>row.firstElementChild.textContent===' +
      JSON.stringify(title) + ')'), 'saved chat ' + title);
    await js('Array.from(document.querySelectorAll(".saved-row")).find(row=>row.firstElementChild.textContent===' +
      JSON.stringify(title) + ').parentElement.querySelector(".chat-more").click()');
  };
  const submitDelete = async () => {
    await wait(() => js('document.getElementById("delete-chat").open'), 'chat delete dialog');
    await click('#delete-chat-submit');
  };
  await chooseSaved('General export');
  await js('renderSavedResults()');
  assert.equal(await js('document.querySelector("#chat-menu").hidden'), false, 'history refresh keeps the menu open');
  assert.ok(await js(`(() => {
    const menu = document.querySelector('#chat-menu');
    const trigger = document.querySelector('#saved .chat-more[aria-expanded="true"]');
    const popup = menu.getBoundingClientRect();
    const anchor = trigger.getBoundingClientRect();
    const gap = Math.min(Math.abs(popup.top - anchor.bottom), Math.abs(anchor.top - popup.bottom));
    return gap <= 5 && Math.abs(popup.right - anchor.right) <= 2 &&
      document.querySelector('#saved').scrollTop === 0 && menu.contains(document.activeElement);
  })()`), 'menu stays beside the saved chat without scrolling its dialog');
  await menuClick('Permanently delete');
  await submitDelete();
  await wait(async () => {
    const groups = await js('window.workbench.history(state.general.id)');
    return groups.every(group => group.sessions.every(session => session.id !== generalChat));
  }, 'native deletion removed original General chat');
  await wait(() => js('!live'), 'confirmed deletion closed only the General terminal');
  await wait(() => bodyIncludes('Chat deleted.'), 'delete feedback displayed');
  assert.ok((await js('window.workbench.history(state.general.id)'))[0].sessions.some(entry => entry.id === forkId));
  assert.ok((await js('window.workbench.history(' + JSON.stringify(firstProject) + ')'))[0].sessions.some(entry => entry.id === id));
  assert.ok((await js('window.workbench.listTerminals()')).some(item => item.id === parallelId));
  await click('[data-dismiss="saved"]');

  const home = path.join(root, 'profiles', first);
  const oldId = writeRollout(home, general.folder);
  const native = openRpc(command, home);
  try {
    await native.initialize();
    await native.request('thread/archive', { threadId: oldId });
  } finally { native.close(); }
  await click('#history');
  await js('const scope = document.querySelector("#saved-scope"); scope.value = "archived"; scope.dispatchEvent(new Event("change"))');
  await wait(() => bodyIncludes('Previously archived'), 'previously archived chat visible without Archive controls');
  await js('Array.from(document.querySelectorAll(".saved-row")).find(row=>row.innerText.includes("Previously archived")).parentElement.querySelector(".chat-more").click()');
  await menuClick('Permanently delete');
  await submitDelete();
  await wait(async () => {
    const groups = await js('window.workbench.history(state.general.id, true)');
    return groups.every(group => group.sessions.every(session => session.id !== oldId));
  }, 'previously archived chat permanently deleted');
  await wait(() => js('!document.getElementById("delete-chat").open'), 'archived delete confirmed');
  await click('[data-dismiss="saved"]');

  const offlineTitle = 'Chat with no CLI delete support';
  const unremovedTitle = 'Chat left behind by CLI';
  const unsupportedId = writeRollout(home, general.folder, offlineTitle);
  const unremovedId = writeRollout(home, general.folder, unremovedTitle);
  interceptedDeletes.set(unsupportedId, 'unsupported');
  interceptedDeletes.set(unremovedId, 'no-op');
  // The same account can have chats under several projects. A workspace mismatch
  // must stop before the CLI is asked to delete anything.
  await js('window.workbench.chatAction(state.general.id,' + JSON.stringify(first) + ',' + JSON.stringify(id) + ',"delete")');
  assert.ok((await js('window.workbench.history(' + JSON.stringify(firstProject) + ')'))[0].sessions.some(entry => entry.id === id));
  for (const title of [offlineTitle, unremovedTitle]) {
    await click('#history');
    await chooseSaved(title);
    await menuClick('Permanently delete');
    await submitDelete();
    await wait(() => js('!document.getElementById("delete-chat").open'), 'confirmed local deletion of ' + title);
    await wait(async () => !(await bodyIncludes(title)) && await bodyIncludes('Chat deleted.'), 'deleted chat disappears from saved list');
    await click('[data-dismiss="saved"]');
  }
  for (const thread of [generalChat, unsupportedId, unremovedId]) {
    assert.equal(fs.existsSync(path.join(home, 'sessions', '2026', '11', '21', 'rollout-2026-11-21T12-00-00-' + thread + '.jsonl')), false);
  }
  const beforeRemove = await js('window.workbench.bootstrap()');
  assert.equal(beforeRemove.projects.find(project => project.id === firstProject).section, 'Development');
  await rightClick(sample + ' .project');
  await menuClick('Remove project');
  await accept();
  await wait(() => js('!document.querySelector(' + JSON.stringify(sample) + ')'), 'remove project from sidebar');
  assert.ok(fs.existsSync(project));
  assert.ok(fs.readdirSync(path.join(root, 'profiles', first, 'sessions', '2026', '11', '21')).some(file => file.endsWith(id + '.jsonl')));
  await win.webContents.reload();
  await wait(async () => {
    try { return (await js('window.workbench.bootstrap()')).settings.shortcuts.general === 'Ctrl+Alt+J'; }
    catch { return false; }
  }, 'custom shortcut persisted');
  await wait(async () => await sidebarWidth() === recordedWidth, 'sidebar width restored after reload');
  const afterReload = await js('window.workbench.history(' + JSON.stringify(general.id) + ',true)');
  for (const thread of [generalChat, oldId, unsupportedId, unremovedId]) {
    assert.ok(afterReload.every(group => group.sessions.every(entry => entry.id !== thread)));
  }
  await click('#accounts');
  await click('[data-panel="skills-panel"]');
  assert.equal(await bodyIncludes('Create New Skill'), false);
  const source = path.join(scratch, 'import-example');
  fs.mkdirSync(path.join(source, 'references'), { recursive: true });
  fs.writeFileSync(path.join(source, 'SKILL.md'), '---\nname: import-example\ndescription: Use for the import integration test.\n---\nRead the reference.\n');
  fs.writeFileSync(path.join(source, 'references', 'example.md'), 'Supporting file');
  pickedFolder = source;
  await click('#skill-import');
  await wait(() => bodyIncludes('import-example is available to all accounts.'), 'shared skill import');
  await js(`(() => {
    const search = document.querySelector('#skill-search');
    search.value = 'not-found';
    search.dispatchEvent(new Event('input'));
  })()`);
  assert.ok(await bodyIncludes('No matching skills'));
  await js(`(() => {
    const search = document.querySelector('#skill-search');
    search.value = '';
    search.dispatchEvent(new Event('input'));
  })()`);
  fs.writeFileSync(path.join(testArea, 'skills-panel-preview.png'), (await win.webContents.capturePage()).toPNG());
  assert.equal(fs.readFileSync(path.join(skillRoot, 'import-example', 'references', 'example.md'), 'utf8'), 'Supporting file');
  fs.writeFileSync(path.join(source, 'references', 'example.md'), 'Changed original');
  await click('#skill-import');
  await wait(() => bodyIncludes('A shared folder named import-example already exists.'), 'shared skill collision');
  assert.equal(fs.readFileSync(path.join(skillRoot, 'import-example', 'references', 'example.md'), 'utf8'), 'Supporting file');
  await click('[aria-label="Delete import-example"]');
  await wait(() => js('document.querySelector("#confirm").open'), 'skill deletion confirmation');
  await click('#confirm button[value="cancel"]');
  assert.ok(fs.existsSync(path.join(skillRoot, 'import-example')));
  await click('[aria-label="Delete import-example"]');
  await accept();
  await wait(() => bodyIncludes('import-example moved to the Recycle Bin.'), 'skill removed from shared library');
  assert.equal(fs.existsSync(path.join(skillRoot, 'import-example')), false);
  assert.equal(fs.readFileSync(path.join(scratch, 'recycled-skill', 'references', 'example.md'), 'utf8'), 'Supporting file');

  const customSkills = path.join(scratch, 'Shared Skills');
  const existingSkill = path.join(customSkills, 'existing-skill');
  fs.mkdirSync(existingSkill, { recursive: true });
  fs.copyFileSync(path.join(source, 'SKILL.md'), path.join(existingSkill, 'SKILL.md'));
  pickedFolder = customSkills;
  await click('#skill-choose-folder');
  await wait(() => bodyIncludes('existing-skill'), 'selected skills folder is listed');
  assert.equal(await js('document.querySelector("#skill-path").textContent'), fs.realpathSync(customSkills));
  pickedFolder = source;
  await click('#skill-import');
  await wait(() => bodyIncludes('import-example is available to all accounts.'), 'import to selected folder');
  assert.equal(fs.readFileSync(path.join(customSkills, 'import-example', 'references', 'example.md'), 'utf8'), 'Changed original');
  assert.equal(fs.existsSync(path.join(skillRoot, 'import-example')), false);
  await click('#skill-reset-folder');
  await wait(async () => (await js('document.querySelector("#skill-path").textContent')) === skillRoot, 'original skills folder restored');
  assert.ok(fs.existsSync(existingSkill));
  assert.equal(fs.readFileSync(path.join(source, 'references', 'example.md'), 'utf8'), 'Changed original');
  await click('[data-panel="updates-panel"]');
  await click('#app-update-check');
  await wait(() => bodyIncludes('Improved workspace startup.'), 'update release notes displayed');
  assert.equal(await js('document.querySelector("#update-alert").hidden'), false);
  await click('#app-update-action');
  await wait(() => js('updateState.phase === "confirming" || updateState.phase === "ready" || updateState.phase === "installing"'), 'download proceeds to restart');
  fs.writeFileSync(path.join(testArea, 'updates-panel-preview.png'), (await win.webContents.capturePage()).toPNG());
  console.log('Windows desktop passed with native foreground Codex, concurrent terminals, linked agent usage reports, account handoff, configurable shortcuts, General, native chat lifecycle, and login fixtures.');
  console.log('Screenshots: ' + output);
  app.quit();
}

run().catch(error => { console.error(error); app.exit(1); });

'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {fileURLToPath} = require('node:url');
const {app,BrowserWindow} = require('electron');
const {planRelease,renderRelease} = require('../scripts/build-site.cjs');
const root = path.join(__dirname,'..');
const scratch = path.join(root,'obj');
fs.mkdirSync(scratch,{recursive:true});
app.disableHardwareAcceleration();
app.setPath('userData',fs.mkdtempSync(path.join(scratch,'site-test-')));

function checkBuildModes() {
  const empty = planRelease({},{});
  assert.equal((renderRelease(empty).match(/Unavailable/g)||[]).length,3);
  const packages = Object.fromEntries(empty.builds.map(b => [b.file,1024]));
  const env = {WORKBENCH_SITE_MODE:'public',WORKBENCH_SITE_VERSION:empty.version};
  assert.equal((renderRelease(planRelease(packages,env)).match(/a download/g)||[]).length,3);
  assert.throws(() => planRelease(packages,{WORKBENCH_SITE_MODE:'public'}));
  delete packages[empty.builds[1].file];
  assert.throws(() => planRelease(packages,env));
  assert.match(renderRelease(planRelease(packages,{})),/Unavailable in this build/);
  assert.match(renderRelease(planRelease(packages,{WORKBENCH_GITHUB_REPOSITORY:'owner/repo'})),/Repository access required/);
}
async function checkPage() {
  checkBuildModes();
  await app.whenReady();
  const win = new BrowserWindow({show:false,useContentSize:true,webPreferences:{backgroundThrottling:false,offscreen:true},width:1440,height:930});
  const wc = win.webContents;
  const run = code => wc.executeJavaScript(code).catch(error => { throw new Error(code, {cause:error}); });
  const cdp = (name,params) => wc.debugger.sendCommand(name,params);
  const tick = () => run('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  const click = selector => run('document.querySelector(' + JSON.stringify(selector) + ').click()');
  async function key(key,code) {
    for(const type of ['keyDown','keyUp']) await cdp('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode:code,text:type==='keyDown' && key==='Enter' ? '\r' : ''});
    await tick();
  }
  await win.loadFile(path.join(root,'dist/site/index.html'));
  wc.debugger.attach();
  await cdp('Emulation.setFocusEmulationEnabled',{enabled:true});
  for(const width of [1440,1024,768,751,750,667,490,390,375,320]) {
    console.log("Checking width", width);
    win.setContentSize(width,width===667?375:900);
    await tick();
    assert.ok(await run('document.documentElement.scrollWidth <= innerWidth'), 'Overflow at '+width);
    await click('.actions .action');
    assert.equal(await run('location.hash'),'#downloads');
    await click('.hero .tour-link');
    assert.equal(await run('document.activeElement.id'),'tour');
    const initial = await run('document.querySelector("#output").textContent');
    await key('Enter',13);
    assert.equal(await run('document.querySelector("#profile").textContent'),'Codex 1');
    await click('[data-project=Orchard]');
    assert.equal(await run('document.querySelector("#output").textContent'),initial);
    await run('scrollTo(0,0)');
    await tick();
    if ([1440,375].includes(width)) fs.writeFileSync(path.join(scratch,'landing-'+width+'.png'),(await wc.capturePage()).toPNG());
  }
  await run('document.querySelector("#tour").click();document.querySelector("[data-project=Orchard]").click();document.querySelector("#tour").click()');
  assert.equal(await run('document.querySelector(".result").textContent'),'Listening on localhost:3000');
  await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await run('document.querySelector("[data-project=Orchard]").focus()');
  await key('Enter',13);
  assert.equal(await run('document.querySelector("#profile").textContent'),'Codex 2');
  assert.equal(await run('document.getAnimations().length'),0);
  for(const selector of ['.caption a','.card-link']) {
    await run('document.querySelector('+JSON.stringify(selector)+').focus()');
    await key('Enter',13);
    assert.ok(await run('document.querySelector("dialog").open'));
    await run('document.querySelector("#capture").decode()');
    await click('#zoom');
    assert.equal(await run('document.querySelector("#zoom").getAttribute("aria-pressed")'),'true');
    await key('Escape',27);
    assert.ok(await run('document.activeElement.matches('+JSON.stringify(selector)+')'));
  }
  await click('.chat-open');
  assert.equal(await run('document.querySelector(".ok").textContent'),'✓ Saved conversation opened');
  await run("document.querySelector('#account').selectedIndex=1;document.querySelector('#account').dispatchEvent(new Event('change'))");
  assert.equal(await run('document.querySelector("#quota").textContent'),'No report linked');
  await run("Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw Error('denied')}}})");
  if (await run('!!document.querySelector(".build button")')) {
    await click('.build button');
    assert.ok(await run('document.querySelector(".build input").value===document.querySelector(".build a").href'));
    await run("Object.defineProperty(navigator,'clipboard',{value:{writeText:async url=>window.copied=url}})");
    await click('.build button');
    assert.ok(await run('window.copied===document.querySelector(".build a").href'));
  }
  await click('.caption a');
  await run("new Promise(resolve=>{const img=document.querySelector('#capture');img.addEventListener('error',resolve,{once:true});img.src='assets/unavailable.webp'}).then(()=>true)");
  assert.match(await run('document.querySelector("#image-error").textContent'),/Retry image/);
  await click('#image-error button');
  await run('document.querySelector("#capture").decode()');
  await click('#close');
  for(const href of await run('Array.from(document.querySelectorAll("a[download]"),a=>a.href)')) assert.ok(fs.statSync(fileURLToPath(href)).size);
  await click('.inline[href="#privacy"]');
  assert.ok(await run('document.querySelector("#privacy").open'));
  await cdp('Emulation.setEmulatedMedia',{features:[{name:'forced-colors',value:'active'}]});
  await run('document.documentElement.style.fontSize="200%"');
  assert.ok(await run('document.documentElement.scrollWidth <= innerWidth'),'320px with enlarged type');
  const staticPage=fs.readFileSync(path.join(root,'dist/site/index.html'),'utf8');
  assert.match(staticPage,/<div id="builds">[\s\S]*?(a download|Repository access required|Unavailable in this build)/);
  await cdp('Emulation.setScriptExecutionDisabled',{value:true});
  await win.loadFile(path.join(root,'dist/site/index.html'));
  const doc = await cdp('DOM.getDocument',{});
  const links = await cdp('DOM.querySelectorAll',{nodeId:doc.root.nodeId,selector:'#builds a,#builds strong'});
  assert.ok(links.nodeIds.length>0,'Install choices survive with scripting disabled');
  console.log('Passed responsive checks at ten widths, project restoration, keyboard, reduced motion, dialogs, enlarged text, downloads and build modes.');
  wc.debugger.detach();
  win.destroy();
  app.quit();
}
checkPage().catch(error=>{console.error(error);app.exit(1)});
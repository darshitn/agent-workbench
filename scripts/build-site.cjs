'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const dist = path.join(root, 'dist');
const platforms = [
  ['Windows x64', 'EXE installer', v => `Agent-Workbench-Setup-${v}-x64.exe`],
  ['macOS Apple silicon', 'arm64 ZIP', v => `Agent-Workbench-${v}-mac-arm64.zip`],
  ['macOS Intel', 'x64 ZIP', v => `Agent-Workbench-${v}-mac-x64.zip`]
];
function planRelease(files, env) {
  const repository = env.WORKBENCH_GITHUB_REPOSITORY || 'darshitn/agent-workbench';
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository)) throw Error('Invalid release repository.');
  const mode = env.WORKBENCH_SITE_MODE || (env.WORKBENCH_GITHUB_REPOSITORY ? 'restricted' : 'local');
  if (!['public','restricted','local'].includes(mode)) throw Error('Invalid site mode.');
  const versions = Object.keys(files).flatMap(file => {
    const match = /^Agent-Workbench-(?:Setup-)?(\d+\.\d+\.\d+)-(?:x64\.exe|mac-(?:arm64|x64)\.zip)$/.exec(file);
    return match ? [match[1]] : [];
  }).sort((a,b) => b.localeCompare(a, 'en', {numeric:true}));
  const version = env.WORKBENCH_SITE_VERSION || versions[0] || require('../package.json').version;
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error('Invalid release version.');
  const builds = platforms.map(([label, type, name]) => {
    const file = name(version);
    return {label, type, file, size: mode === 'restricted' ? 0 : files[file] || 0};
  });
  if (mode === 'public' && (!env.WORKBENCH_SITE_VERSION || builds.some(b => !b.size))) {
    throw Error('Public site requires an explicit version and all three nonempty desktop packages.');
  }
  return {mode, version, builds, repository};
}
function renderRelease(plan) {
  const {mode, version, repository, builds} = plan;
  const releases = 'https://github.com/' + repository + '/releases';
  if (mode === 'restricted') return '<p>Repository access required</p><a class="action" href="' + releases + '">Open repository releases ↗</a>';
  const rows = builds.map(({label,type,file,size}) => {
    const control = size ? '<a download href="downloads/' + file + '">' + label + ' ↓</a>' : '<strong>' + label + '</strong>';
    return '<div class="build"><div>' + control + '<small>' + type + ' · ' + (size ? (size / 1048576).toFixed(1) + ' MiB' : 'Unavailable in this build') + '</small></div></div>';
  });
  return '<p>Preview ' + version + '</p>' + rows.join('') + '<a class="inline" href="' + releases + '/tag/v' + version + '">Release notes (repository access) ↗</a>';
}
function build() {
  fs.mkdirSync(dist,{recursive:true});
  const files = Object.fromEntries(fs.readdirSync(dist,{withFileTypes:true}).filter(e => e.isFile()).map(e => [e.name,fs.statSync(path.join(dist,e.name)).size]));
  const plan = planRelease(files,process.env);
  const site = path.join(dist,'site');
  const downloads = path.join(site,'downloads');
  fs.cpSync(path.join(root,'site'),site,{recursive:true});
  fs.mkdirSync(downloads,{recursive:true});
  fs.copyFileSync(path.join(root,'PRIVACY.md'),path.join(site,'privacy.txt'));
  for (const b of plan.builds) if (b.size) fs.copyFileSync(path.join(dist,b.file),path.join(downloads,b.file));
  for (const file of fs.readdirSync(downloads)) {
    if (/^Agent-Workbench-(Setup-[\w.-]+\.exe|[\w.-]+-mac-(x64|arm64)\.zip)$/.test(file) && !plan.builds.some(b => b.file === file && b.size)) fs.unlinkSync(path.join(downloads,file));
  }
  const offer = plan.mode === 'restricted' ? 'Repository access required' : plan.builds.some(b => b.size) ? 'Get the preview' : 'Check availability';
  const html = fs.readFileSync(path.join(site,'index.html'),'utf8').replace(/<div id="builds">[\s\S]*?<\/div>/, '<div id="builds">' + renderRelease(plan) + '</div>').replace('../PRIVACY.md','privacy.txt').replaceAll('data-offer>Repository access required','data-offer>' + offer);
  fs.writeFileSync(path.join(site,'index.html'),html);
  fs.writeFileSync(path.join(site,'downloads.js'),'window.workbenchDownloads = ' + JSON.stringify(plan.builds.filter(b=>b.size)) + ';\n');
  console.log('Built ' + plan.mode + ' preview ' + plan.version + ' with ' + plan.builds.filter(b=>b.size).length + ' packages.');
}
if (require.main === module) build();
module.exports = {planRelease,renderRelease};
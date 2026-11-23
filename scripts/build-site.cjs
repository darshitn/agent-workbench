'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { version } = require('../package.json');
const root = path.join(__dirname, '..');
const dist = path.join(root, 'dist');
const site = path.join(dist, 'site');
const downloads = path.join(site, 'downloads');
const repository = process.env.WORKBENCH_GITHUB_REPOSITORY;
if (repository && !/^[\w.-]+\/[\w.-]+$/.test(repository)) {
  throw new Error('Set WORKBENCH_GITHUB_REPOSITORY to owner/repository.');
}
const releasePage = repository ? 'https://github.com/' + repository + '/releases' : null;

fs.mkdirSync(site, { recursive: true });
fs.cpSync(path.join(root, 'site'), site, { recursive: true });
fs.mkdirSync(downloads, { recursive: true });

const builds = [
  { label: 'Windows · x64 installer', file: `Agent-Workbench-Setup-${version}-x64.exe` },
  { label: 'macOS · Apple silicon ZIP', file: `Agent-Workbench-${version}-mac-arm64.zip` },
  { label: 'macOS · Intel ZIP', file: `Agent-Workbench-${version}-mac-x64.zip` }
].filter(({ file }) => !releasePage && fs.existsSync(path.join(dist, file)));
for (const { file } of builds) fs.copyFileSync(path.join(dist, file), path.join(downloads, file));
for (const file of fs.readdirSync(downloads)) {
  if (/^Agent-Workbench-(Setup-[\w.-]+\.exe|[\w.-]+-mac-(x64|arm64)\.zip)$/.test(file) && !builds.some(build => build.file === file)) {
    fs.unlinkSync(path.join(downloads, file));
  }
}

const manifest = 'window.workbenchDownloads = ' + JSON.stringify(builds) + ';\n' +
  'window.workbenchRelease = ' + JSON.stringify(releasePage) + ';\n';
fs.writeFileSync(path.join(site, 'downloads.js'), manifest);
console.log(`Built dist/site with ${builds.length} downloadable package(s).`);

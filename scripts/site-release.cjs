'use strict';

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

module.exports = { planRelease };

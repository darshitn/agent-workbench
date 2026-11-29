'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { version } = require('./package.json');

const release = process.argv.includes('always');
const signedMac = process.env.WORKBENCH_SIGN_MAC === '1';
const repository = process.env.WORKBENCH_GITHUB_REPOSITORY;
const feedRepo = process.env.WORKBENCH_UPDATE_REPO;
if (feedRepo && !/^[\w.-]+\/[\w.-]+$/.test(feedRepo)) throw new Error('Invalid update repository');
const publisherName = process.env.WORKBENCH_WINDOWS_PUBLISHER?.trim();
if (release) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Use a stable package version for public releases.');
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository || '')) throw new Error('Set WORKBENCH_GITHUB_REPOSITORY to owner/repository.');
  if (!publisherName) throw new Error('Set WORKBENCH_WINDOWS_PUBLISHER to the Authenticode publisher common name.');
  if (!process.env.CSC_LINK || !process.env.GH_TOKEN) throw new Error('Configure the signing certificate and GitHub token before preparing a release.');
  const notes = fs.readFileSync(path.join(__dirname, 'RELEASE-NOTES.md'), 'utf8').trim();
  if (notes.split(/\r?\n/, 1)[0] !== '# ' + version || !notes.includes('\n')) {
    throw new Error('Start RELEASE-NOTES.md with # ' + version + ' and include the changes in this version.');
  }
}
const [owner, repo] = (repository || '').split('/');

module.exports = {
  appId: 'io.agentworkbench.desktop',
  productName: 'Agent Workbench',
  executableName: 'AgentWorkbench',
  directories: { output: 'dist', buildResources: 'build' },
  files: ['app/**/*', 'package.json'],
  asar: true,
  asarUnpack: ['**/node_modules/node-pty/**/*'],
  electronFuses: {
    runAsNode: false,
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: false,
    enableEmbeddedAsarIntegrityValidation: true,
    onlyLoadAppFromAsar: true
  },
  npmRebuild: false,
  forceCodeSigning: release || signedMac || Boolean(feedRepo),
  ...(process.platform === 'win32' || process.platform === 'darwin' ? { electronDist: 'node_modules/electron/dist' } : {}),
  async afterPack({ electronPlatformName, appOutDir }) {
    if (electronPlatformName !== 'darwin') return;
    const pty = path.join(appOutDir, 'AgentWorkbench.app', 'Contents', 'Resources',
      'app.asar.unpacked', 'node_modules', 'node-pty');
    require('./scripts/prepare-mac-pty.cjs').prepareMacPty(pty);
  },
  mac: {
    ...(signedMac ? { hardenedRuntime: true, notarize: Boolean(feedRepo) } : { identity: '-', hardenedRuntime: false }),
    extraResources: ['THIRD-PARTY-NOTICES.md', 'PRIVACY.md'],
    icon: 'build/icon.icns', category: 'public.app-category.developer-tools',
    target: ['zip'], artifactName: 'Agent-Workbench-${version}-mac-${arch}.${ext}'
  },
  win: {
    extraFiles: ['THIRD-PARTY-NOTICES.md', 'PRIVACY.md'],
    icon: 'build/icon.ico',
    target: [{ target: 'nsis', arch: ['x64'] }],
    verifyUpdateCodeSignature: true,
    ...(release || feedRepo ? { signtoolOptions: { publisherName } } : {})
  },
  nsis: {
    artifactName: 'Agent-Workbench-Setup-${version}-${arch}.${ext}',
    oneClick: false,
    perMachine: false,
    allowElevation: false,
    deleteAppDataOnUninstall: false
  },
  ...(release ? {
    publish: { provider: 'github', owner, repo, private: false, releaseType: 'draft', vPrefixedTagName: true },
    releaseInfo: { releaseNotesFile: 'RELEASE-NOTES.md' }
  } : { publish: feedRepo ? { provider: 'generic', url: 'https://github.com/' + feedRepo + '/releases/latest/download/', channel: process.platform === 'darwin' ? 'latest-' + process.arch : 'latest' } : null })
};

'use strict';

const fs = require('node:fs');
const path = require('node:path');

function prepareMacPty(directory) {
  // npm sometimes extracts the helper with data-file permissions. It must be executable
  // both in a source checkout and in the unpacked application before code signing.
  for (const subdir of ['prebuilds/darwin-arm64', 'prebuilds/darwin-x64', 'build/Release']) {
    const file = path.join(directory, subdir, 'spawn-helper');
    if (fs.existsSync(file)) fs.chmodSync(file, 0o755);
  }
}

if (require.main === module && process.platform === 'darwin') {
  prepareMacPty(path.dirname(require.resolve('node-pty/package.json')));
}
module.exports = { prepareMacPty };

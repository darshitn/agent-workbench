'use strict';

const fs = require('node:fs');
const path = require('node:path');

function validateCustomCommand(input) {
  const name = typeof input?.command === 'string' ? input.command.trim() : '';
  const args = input?.args;
  if (!name || name.length > 1024 || /[\x00-\x1f"]/.test(name)) {
    throw new Error('Enter an executable name or a full path without quotes.');
  }
  if (!Array.isArray(args) || args.length > 50 ||
      args.some(arg => typeof arg !== 'string' || arg.length > 1024 || /[\x00-\x1f]/.test(arg))) {
    throw new Error('Enter up to 50 arguments, one per line.');
  }
  const absolute = path.isAbsolute(name);
  if (!absolute && !/^[\w.-]+$/.test(name)) {
    throw new Error('Use an executable name from PATH or enter its full path. Put arguments below.');
  }
  return { name, args, absolute };
}

function customCli(input, env = process.env, fallback = []) {
  const { name, args, absolute } = validateCustomCommand(input);
  if (process.platform === 'darwin') {
    const folders = (env.PATH || '').split(':').filter(folder => path.isAbsolute(folder));
    if (env.HOME) folders.push(path.join(env.HOME, '.local', 'bin'));
    folders.push('/opt/homebrew/bin', '/usr/local/bin');
    for (const file of absolute ? [name] : folders.map(folder => path.join(folder, name))) {
      try {
        fs.accessSync(file, fs.constants.X_OK);
        if (fs.statSync(file).isFile()) return { label: path.basename(file), command: file, args, extraEnv: {} };
      } catch { /* Continue searching the executable path. */ }
    }
    throw new Error('Executable not found. Install the CLI or enter its full path.');
  }
  const extension = path.extname(name).toLowerCase();
  const suffixes = ['.exe', '.com', '.cmd', '.bat', '.ps1'];
  if (absolute && extension && !suffixes.includes(extension)) {
    throw new Error('Choose an .exe, .com, .cmd, .bat, or .ps1 file. To run another script type, launch its interpreter.');
  }
  const names = suffixes.includes(extension) ? [name] : suffixes.map(suffix => name + suffix);
  const searchPath = env.PATH || Object.entries(env).find(([key]) => key.toLowerCase() === 'path')?.[1] || '';
  const locations = absolute ? [''] : searchPath.split(path.delimiter)
    .map(folder => folder.trim().replace(/^"(.*)"$/, '$1')).filter(folder => path.isAbsolute(folder));
  const candidates = locations.flatMap(location => names.map(candidate => location ? path.join(location, candidate) : candidate));
  if (!absolute) candidates.push(...fallback);
  if (!absolute && /^qoder(?:cli)?(?:\.exe)?$/i.test(name) && env.USERPROFILE && path.isAbsolute(env.USERPROFILE)) {
    candidates.unshift(path.join(env.USERPROFILE, '.qoder', 'bin', 'qodercli', 'qodercli.exe'));
  }
  for (const file of candidates) {
      try { if (!fs.statSync(file).isFile()) continue; }
      catch { continue; }
      const label = path.basename(file, path.extname(file));
      const type = path.extname(file).toLowerCase();
      if (['.ps1', '.cmd', '.bat'].includes(type)) {
        if (type !== '.ps1' && args.some(arg => /["%&|<>^!]/.test(arg))) {
          throw new Error('That Windows command wrapper cannot safely receive shell operators. Select the native executable instead.');
        }
        const shell = path.join(env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
        // Transfer the command and its arguments as data, without interpolating shell code.
        const script = '$cli = ConvertFrom-Json $env:WORKBENCH_CUSTOM_CLI; Remove-Item Env:WORKBENCH_CUSTOM_CLI; ' +
          '$cliArgs = @($cli.args); & $cli.file @cliArgs; $ok = $?; ' +
          'if ($null -ne $LASTEXITCODE) { exit $LASTEXITCODE }; if (-not $ok) { exit 1 }';
        return {
          label, command: shell,
          args: ['-NoLogo', '-NoProfile', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
          extraEnv: { WORKBENCH_CUSTOM_CLI: JSON.stringify({ file, args }) }
        };
      }
      return { label, command: file, args, extraEnv: {} };
  }
  throw new Error('Executable not found. Install the CLI, restart Workbench if PATH changed, or enter its full path.');
}

module.exports = { customCli, validateCustomCommand };

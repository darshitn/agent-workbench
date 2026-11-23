'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');

function skillName(value) {
  if (typeof value !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) || value.length > 64 ||
      /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])$/.test(value)) {
    throw new Error('Use up to 64 lowercase letters and numbers, with hyphens between words.');
  }
  return value;
}

async function stat(file) {
  try { return await fs.lstat(file); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

function sharedSkills(root) {
  async function list() {
    if (!await stat(root)) return [];
    const entries = await fs.readdir(root, { withFileTypes: true });
    const skills = await Promise.all(entries.map(async entry => {
      if ((!entry.isDirectory() && !entry.isSymbolicLink()) || entry.name.startsWith('.')) return null;
      const file = path.join(root, entry.name, 'SKILL.md');
      return (await stat(file))?.isFile() ? { name: entry.name, removable: entry.isDirectory() } : null;
    }));
    return skills.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
  }

  async function install(name, prepare) {
    const destination = path.join(root, skillName(name));
    function conflict() {
      return new Error('A shared folder named ' + name + ' already exists. Choose a different name or update the existing skill in the shared folder.');
    }
    if (await stat(destination)) throw conflict();
    await fs.mkdir(root, { recursive: true });
    // Stage beside the skills directory so Codex cannot discover unfinished copies.
    const stage = await fs.mkdtemp(path.join(path.dirname(root), '.workbench-skill-'));
    const stagedSkill = path.join(stage, 'skill');
    try {
      await prepare(stagedSkill);
      if (await stat(destination)) throw conflict();
      try { await fs.rename(stagedSkill, destination); }
      catch (error) { if (await stat(destination)) throw conflict(); throw error; }
      return name;
    } finally {
      await fs.rm(stage, { recursive: true, force: true });
    }
  }

  async function importFolder(source) {
    if (!(await stat(source))?.isDirectory()) throw new Error('Choose a regular skill folder.');
    const manifest = path.join(source, 'SKILL.md');
    if (!(await stat(manifest))?.isFile()) throw new Error('Choose a folder containing a SKILL.md file.');
    const name = skillName(path.basename(source));
    return install(name, directory => fs.cp(source, directory, {
      recursive: true,
      errorOnExist: true,
      force: false,
      async filter(file) {
        const entry = await fs.lstat(file);
        if (!entry.isDirectory() && !entry.isFile()) throw new Error('The skill contains a link or a special file. Import a folder with regular files.');
        return true;
      }
    }));
  }

  async function remove(name, trash) {
    const match = (await list()).find(entry => entry.name === name);
    if (!match?.removable || !(await stat(root))?.isDirectory()) {
      throw new Error('Only folders in the shared skills library can be deleted here.');
    }
    const library = await fs.realpath(root);
    const target = path.join(library, match.name);
    if (path.dirname(target) !== library || !(await stat(target))?.isDirectory() ||
        await fs.realpath(target) !== target || !(await stat(path.join(target, 'SKILL.md')))?.isFile()) {
      throw new Error('The skill folder changed. Refresh the list and try again.');
    }
    await trash(target);
  }

  return { root, list, importFolder, remove };
}

module.exports = { sharedSkills };

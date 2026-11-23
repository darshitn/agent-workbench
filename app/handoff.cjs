'use strict';

const { constants } = require('node:fs');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { uuid } = require('./storage.cjs');

function fileName(accountId) {
  if (!uuid.test(accountId)) throw new Error('Invalid handoff identifiers.');
  return accountId + '.md';
}

async function statIfExists(file) {
  try { return await fs.lstat(file); }
  catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function localFile(project, name, create = false) {
  let directory = await fs.realpath(project.folder);
  for (const part of ['.agent-workbench', 'handoffs']) {
    directory = path.join(directory, part);
    if (create) {
      try { await fs.mkdir(directory); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
    }
    const entry = await statIfExists(directory);
    if (!entry) return null;
    if (!entry.isDirectory() || entry.isSymbolicLink()) {
      throw new Error('The project handoff directory must be a regular folder.');
    }
  }
  const file = path.join(directory, name);
  const existing = await statIfExists(file);
  if (existing && (!existing.isFile() || existing.isSymbolicLink())) {
    throw new Error('The project handoff must be a regular file.');
  }
  return { directory, file, exists: Boolean(existing) };
}

async function ensureIgnore(directory) {
  const file = path.join(directory, '.gitignore');
  const entry = await statIfExists(file);
  if (entry && (!entry.isFile() || entry.isSymbolicLink())) {
    throw new Error('The project handoff ignore rule must be a regular file.');
  }
  const existing = entry ? await fs.readFile(file, 'utf8') : '';
  if (existing.trimEnd().split(/\r?\n/).at(-1) === '*') return;
  await fs.appendFile(file, (existing && !existing.endsWith('\n') ? '\n' : '') + '*\n');
}

async function writeProjectHandoff(project, accountId, text) {
  const { directory, file } = await localFile(project, fileName(accountId), true);
  await ensureIgnore(directory);
  const temporary = file + '.' + randomUUID() + '.tmp';
  try {
    await fs.writeFile(temporary, text, { flag: 'wx', mode: 0o600 });
    await fs.rename(temporary, file);
    return file;
  } finally { await fs.rm(temporary, { force: true }); }
}

async function restoreHandoff(storage, project, accountId) {
  const name = fileName(accountId);
  const local = await localFile(project, name);
  if (local?.exists) return local.file;
  if (!uuid.test(project.id)) throw new Error('Invalid project identifier.');
  const legacy = path.join(storage, 'handoffs', project.id + '-' + name);
  if (!(await statIfExists(legacy))?.isFile()) return null;
  const { directory, file } = await localFile(project, name, true);
  await ensureIgnore(directory);
  try { await fs.copyFile(legacy, file, constants.COPYFILE_EXCL); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  return file;
}

module.exports = { writeProjectHandoff, restoreHandoff };

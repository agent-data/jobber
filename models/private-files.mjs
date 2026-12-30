import { randomUUID } from 'node:crypto';
import { closeSync, fsyncSync, linkSync, lstatSync, openSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Locks belong to open descriptors, never to replaceable drafts. See
// docs/storage.md#interrupted-saves for the Mac and Linux contracts.
function checkOwner(file, path, directory = false) {
  if (!(directory ? file.isDirectory() : file.isFile() && file.nlink === 1) ||
      file.uid !== process.getuid() || (file.mode & 0o077))
    throw new Error(`Check ownership and permissions on ${path}. Use a private ${directory ? 'directory (700)' : 'file (600)'} owned by your account.`);
}

export function checkPrivate(path, directory = false) {
  const file = lstatSync(path, { throwIfNoEntry: false });
  if (file) checkOwner(file, path, directory);
}

export function acquireLock(home, name, busy) {
  checkPrivate(home, true);
  const path = join(home, name);
  // Open existing locks only through SQLite. A raw close on another
  // descriptor in this process can release all POSIX locks on that file.
  try { closeSync(openSync(path, 'wx', 0o600)); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  checkOwner(lstatSync(path), path);
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
  const db = new DatabaseSync(path);
  try {
    // Only reserve the writer. Never add data, a schema or a disk journal.
    db.exec('PRAGMA journal_mode=MEMORY; BEGIN IMMEDIATE');
    return () => {
      try { db.exec('ROLLBACK'); }
      finally { db.close(); }
    };
  } catch (error) {
    db.close();
    if (error.code === 'ERR_SQLITE_ERROR' && (error.errcode & 255) === 5)
      throw new Error(busy, { cause: error });
    throw error;
  }
}

export function lockSettings(home) {
  return acquireLock(home, 'settings.lock', 'Another Jobber update is active. Wait for it to finish and retry.');
}

export function withSave(home, publish) {
  const release = lockSettings(home);
  try { return publish(); }
  finally { release(); }
}

export function replacePrivate(path, content, { create = false } = {}) {
  const draft = path + '.' + randomUUID() + '.tmp';
  const fd = openSync(draft, 'wx', 0o600);
  try {
    try { writeFileSync(fd, content); fsyncSync(fd); }
    finally { closeSync(fd); }
    if (create) linkSync(draft, path);
    else renameSync(draft, path);
  } catch (error) {
    unlinkSync(draft);
    throw error;
  }
  if (create) unlinkSync(draft);
}

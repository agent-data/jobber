// A package lock can't identify edits deep inside an ignored directory.
// Capture one digest per producer, never a list of owner filenames.
// See ../docs/storage.md#uninstall-preview.
import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, readlinkSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { replacePrivate } from '../models/private-files.mjs';
import { home, readOwnership } from './runtime-record.mjs';

export const app = resolve(import.meta.dirname, '..');
export const evidence = join(home, 'installation-files.json');
export const packages = join(app, 'node_modules');
export const identity = info => info.dev + ':' + info.ino;
export const inspect = path => lstatSync(path, { bigint: true, throwIfNoEntry: false });

// lstat doesn't follow a final link. Check the real parent too. Directory
// mtimes include changes to separately owned children such as Workflow.
function fingerprint(root) {
  const digest = createHash('sha256');
  const device = inspect(root)?.dev;
  if (device === undefined || realpathSync(root) !== root) return;
  function visit(path, name) {
    const info = inspect(path);
    if (!info || info.dev !== device) throw new Error('Storage changed.');
    digest.update(JSON.stringify([name, String(info.ino), String(info.mode)]));
    if (info.isDirectory()) {
      for (const child of readdirSync(path).sort()) visit(join(path, child), join(name, child));
    } else if (info.isSymbolicLink()) digest.update(JSON.stringify(readlinkSync(path)));
    else if (info.isFile()) digest.update([info.size, info.mtimeNs, info.ctimeNs].join(':'));
    else throw new Error('Unrecognized file type.');
  }
  visit(root, '');
  return digest.digest('hex');
}

export function generatedFiles() {
  const saved = readOwnership(evidence);
  const groups = saved?.app === app && saved.home === home ? saved.groups : {};
  return {
    matches(path) {
      try { return Boolean(groups[path]) && groups[path] === fingerprint(path); }
      catch { return false; }
    },
    record(paths) {
      for (const path of paths) groups[path] = fingerprint(path);
      replacePrivate(evidence, JSON.stringify({ app, home, groups }) + '\n');
    },
  };
}

// The installer runs this only after npm ci replaced the package set.
if (process.argv[1] === fileURLToPath(import.meta.url)) generatedFiles().record([packages]);

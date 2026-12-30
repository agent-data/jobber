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
export const eve = join(app, '.eve');
export const workflow = join(eve, '.workflow-data');
export const buildOutputs = [eve, join(app, '.jobber-build'), join(app, '.output')];
export const buildCaches = [join(packages, '.cache'), join(packages, '.nitro')];
export const identity = info => info.dev + ':' + info.ino;
export const inspect = path => lstatSync(path, { bigint: true, throwIfNoEntry: false });

// Eve 1.27 can leave empty session directories after a chat. Even a
// single file or link here requires separate review before removal.
function emptySandbox(path, device) {
  const info = inspect(path);
  return info?.isDirectory() && info.dev === device &&
    readdirSync(path).every(child => emptySandbox(join(path, child), device));
}

// lstat doesn't follow a final link. Check the real parent too. Directory
// mtimes include changes to separately owned children such as Workflow.
function fingerprint(root) {
  const digest = createHash('sha256');
  const directory = inspect(root);
  if (!directory?.isDirectory() || realpathSync(root) !== root) return;
  const device = directory.dev;
  function visit(path, name) {
    const info = inspect(path);
    if (!info || info.dev !== device) throw new Error('Storage changed.');
    digest.update(JSON.stringify([name, String(info.ino), String(info.mode)]));
    if (info.isDirectory()) {
      for (const child of readdirSync(path).sort()) {
        const next = join(path, child);
        if (root === packages && buildCaches.includes(next) || next === workflow) continue;
        if (path === eve && child === 'sandbox-cache' && emptySandbox(next, device)) continue;
        visit(next, join(name, child));
      }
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

// Only the producer can vouch for new output. Never adopt a pre-existing
// directory, including owner additions made before a subsequent rebuild.
export function preparing(paths) {
  const generated = generatedFiles();
  const owned = paths.filter(path => !inspect(path) || generated.matches(path));
  return () => generated.record(owned);
}

// The installer runs this only after npm ci replaced the package set.
if (process.argv[1] === fileURLToPath(import.meta.url)) generatedFiles().record([packages]);

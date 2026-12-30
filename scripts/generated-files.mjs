// A package lock can't identify edits deep inside an ignored directory.
// Capture one digest per producer, never a list of owner filenames.
// See ../docs/storage.md#uninstall-preview.
import { createHash } from 'node:crypto';
import { closeSync, fstatSync, lstatSync, openSync, readdirSync, readFileSync,
  readlinkSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { replacePrivate } from '../models/private-files.mjs';
import { home, readOwnership } from './runtime-record.mjs';

export const app = resolve(import.meta.dirname, '..');
export const evidence = join(app, '.jobber-generated.json');
export const writer = evidence + '.lock';
export const tools = join(home, 'installation-files.json');
export const administration = join(app, '.git');
export const packages = join(app, 'node_modules');
export const eve = join(app, '.eve');
export const workflow = join(eve, '.workflow-data');
export const linq = join(app, 'optional/linq');
export const linqLink = join(linq, 'current');
export const buildOutputs = [eve, join(app, '.jobber-build'), join(app, '.output')];
export const buildCaches = [join(packages, '.cache'), join(packages, '.nitro')];
export const identity = info => info.dev + ':' + info.ino;
export const inspect = path => lstatSync(path, { bigint: true, throwIfNoEntry: false });

// HostSandbox retains a session copy of the compiled skills on shutdown.
// Accept only the same bytes. Never follow links or read unrelated files.
// https://eve.dev/docs/sandbox/host#skills-and-workspace-files
function hostSkills(path, device, name = '') {
  const info = inspect(path);
  if (!info || info.dev !== device) return false;
  if (info.isDirectory())
    return readdirSync(path).every(child => hostSkills(join(path, child), device, join(name, child)));
  const relative = /^host\/sessions\/[a-f0-9]{24}\/skills\/(.+)$/.exec(name)?.[1];
  if (!relative || !info.isFile()) return false;
  const original = join(eve, 'compile/workspace-resources/__root__/skills', relative);
  const source = inspect(original);
  return source?.isFile() && info.size === source.size && realpathSync(original) === original &&
    readFileSync(original).equals(readFileSync(path));
}

// lstat doesn't follow a final link. Check the real parent too. Directory
// mtimes include changes to separately owned children such as Workflow.
function fingerprint(root) {
  const digest = createHash('sha256');
  const directory = inspect(root);
  if (root === linqLink && directory?.isSymbolicLink() && realpathSync(dirname(root)) === linq)
    return digest.update(JSON.stringify([identity(directory), readlinkSync(root)])).digest('hex');
  if (!directory?.isDirectory() || realpathSync(root) !== root) return;
  const device = directory.dev;
  function visit(path, name) {
    const info = inspect(path);
    if (!info || info.dev !== device) throw new Error('Storage changed.');
    digest.update(JSON.stringify([name, identity(info), String(info.mode)]));
    if (info.isDirectory()) {
      for (const child of readdirSync(path).sort()) {
        // Git refreshes the index on ordinary status. Its staged and
        // hidden changes are checked through Git before removal.
        if (path === administration && child === 'index') continue;
        const next = join(path, child);
        if (root === packages && buildCaches.includes(next) || next === workflow) continue;
        if (path === eve && child === 'sandbox-cache' && hostSkills(next, device)) continue;
        visit(next, join(name, child));
      }
    } else if (info.isSymbolicLink()) digest.update(JSON.stringify(readlinkSync(path)));
    else if (info.isFile()) digest.update([info.size, info.mtimeNs, info.ctimeNs].join(':'));
    else throw new Error('Unrecognized file type.');
  }
  visit(root, '');
  return digest.digest('hex');
}

// Different homes have different runtime locks. Reserve this checkout for
// publication, package replacement, or approved recheck and removal.
// https://git-scm.com/docs/api-lockfile
export function reserveWriter(expected) {
  const sameApp = () => {
    const info = inspect(app);
    return info?.isDirectory() && identity(info) === expected && realpathSync(app) === app;
  };
  const changed = new Error('Application changed. Check the selected checkout before retrying.');
  if (!sameApp()) throw changed;
  let fd;
  try { fd = openSync(writer, 'wx', 0o600); }
  catch (error) {
    if (error.code === 'EEXIST') throw new Error('Another operation may be active. Check ' + writer + ' before retrying.');
    throw error;
  }
  const owner = identity(fstatSync(fd, { bigint: true }));
  function held() {
    const file = inspect(writer);
    return file?.isFile() && identity(file) === owner && sameApp();
  }
  function release() {
    // Keep the descriptor open until release so its inode cannot be reused.
    try { if (held()) unlinkSync(writer); }
    finally { closeSync(fd); }
  }
  try {
    if (!held()) throw changed;
    writeFileSync(fd, String(process.pid));
    return { held, release };
  } catch (error) { release(); throw error; }
}

// The private installer owns acquisition and revision. A generated group
// belongs to one physical private home. When a second installation reuses
// this checkout, neither home can claim exclusive use again.
export function generatedFiles(root = app, heldWriter) {
  const file = root === app ? evidence : tools;
  const original = root === app && identity(inspect(app));
  // Standalone Linq software preparation may precede a private home.
  const privateHome = inspect(home);
  const owner = privateHome?.isDirectory() ? identity(privateHome) : undefined;
  const before = inspect(file);
  let saved;
  try { saved = readOwnership(file); }
  catch { saved = {}; } // A foreign or invalid file never authorizes replacement.
  const valid = saved?.format === 'jobber-generated-v1' &&
    (saved.owner === null || /^\d+:\d+$/.test(saved.owner)) &&
    Object.keys(saved).length === 3 && saved.groups && typeof saved.groups === 'object' &&
    !Array.isArray(saved.groups) && Object.values(saved.groups).every(group => /^[a-f0-9]{64}$/.test(group));
  // A supplied checkout can serve several homes before its first build.
  // Only a known producer can establish ownership. Observe packages before
  // npm ci, since an initially empty checkout will have packages afterward.
  const preinstalled = root === app && !saved && inspect(packages);
  const exclusive = valid && saved.owner === owner;
  const groups = exclusive ? saved.groups : {};
  function publish(owner, groups) {
    const reservation = original && !heldWriter && reserveWriter(original);
    if (heldWriter && !heldWriter.held()) throw new Error('Application reservation changed. Retry setup.');
    try {
      // A different home can select this checkout while the build runs.
      // Never overwrite the intervening invalidation with stale evidence.
      const current = inspect(file);
      if (before?.ino !== current?.ino || before?.ctimeNs !== current?.ctimeNs) {
        if (owner === null) throw new Error('Installation files changed. Retry setup.');
        return;
      }
      replacePrivate(file, JSON.stringify({ format: 'jobber-generated-v1', owner, groups }) + '\n',
        { create: !saved });
    } finally { if (reservation) reservation.release(); }
  }
  return {
    exclusive, shared: valid && !exclusive,
    select() {
      if (heldWriter ? !heldWriter.held() : inspect(writer))
        throw new Error('Another operation may be active. Check ' + writer + ' before retrying.');
      if (valid && !exclusive && saved.owner !== null) publish(null, {});
    },
    matches(path) {
      const prior = groups[relative(root, path)];
      try { return Boolean(prior) && prior === fingerprint(path); }
      catch { return false; }
    },
    record(paths) {
      if (!owner || preinstalled || saved && !exclusive) return;
      for (const path of paths) groups[relative(root, path)] = fingerprint(path);
      if (paths.length) publish(owner, groups);
    },
  };
}

// Never adopt a pre-existing directory or an owner addition during a rebuild.
export function preparing(paths, root = app) {
  const generated = generatedFiles(root);
  const owned = paths.filter(path => !inspect(path) || generated.matches(path));
  return () => generated.record(owned);
}

// Called on first placement and when this app is selected again.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const generated = generatedFiles();
  generated.select();
  if (process.argv.includes('downloaded')) generated.record([administration]);
  if (process.argv.includes('node')) generatedFiles(home).record([join(home, 'node')]);
}

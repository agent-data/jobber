import { spawnSync } from 'node:child_process';
import { hash } from 'node:crypto';
import { copyFileSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { platformEnvironment } from './service-environment.mjs';

const checkout = join(import.meta.dirname, '..');
const labels = { linq: 'Linq CLI', opencode: 'OpenCode delivery client' };
const repair = {
  linq: 'The Linq CLI is missing or needs repair. Review setup before starting the local listener.\n' +
    'npm run --silent setup -- --json --software-only --feature linq-listener',
  opencode: 'The OpenCode delivery client needs repair before the next attempt. Review setup.\n' +
    'npm run --silent setup -- --json --software-only --feature opencode-updates',
};
const inputs = ['package.json', 'package-lock.json'];

function project(id, root) {
  if (!Object.hasOwn(labels, id)) throw new Error('Unknown optional software.');
  return join(realpathSync(root), 'optional', id);
}

function verifyFiles(id, root, stage) {
  const projectDir = project(id, root);
  const path = stage ?? realpathSync(join(projectDir, 'current'));
  if (dirname(path) !== projectDir) throw new Error('Expected software in this project.');
  for (const file of inputs) {
    if (!readFileSync(join(path, file)).equals(readFileSync(join(projectDir, file))))
      throw new Error('The software requirements changed.');
  }
  // A CLI version check can succeed using the preview's ancestor @oclif/core.
  // Both locks have only required registry packages. Revisit on adding platform
  // variants, links or optional dependencies. See optional/README.md.
  const { packages } = JSON.parse(readFileSync(join(path, 'package-lock.json')));
  for (const [location, pkg] of Object.entries(packages)) {
    if (!location) continue;
    const manifest = join(path, location, 'package.json');
    if (realpathSync.native(manifest) !== manifest || JSON.parse(readFileSync(manifest)).version !== pkg.version)
      throw new Error('A local dependency differs from the reviewed installation.');
  }
  return id === 'linq' ? linqFiles(root, path) : openCodeFiles(path);
}

function verify(id, root, stage) {
  const files = verifyFiles(id, root, stage);
  return id === 'linq' ? linq(files) : openCode(files);
}

/** Status checks the selected files without running the CLI or importing the client. */
export function softwareStatus(id) {
  const label = labels[id];
  try {
    verifyFiles(id, checkout);
    return { id, label, filesVerified: true };
  } catch {
    return { id, label, filesVerified: false, next: repair[id] };
  }
}

// Multiple lines or receivers can share a single repair.
export function softwareAdvice({ connections, destinations }) {
  const steps = [...connections, ...destinations].map(item => item.software?.next).filter(Boolean);
  return [...new Set(steps)].join('\n');
}

function entry(dir, name, target, sha256) {
  const location = join(dir, 'node_modules', name);
  const pkg = JSON.parse(readFileSync(join(location, 'package.json')));
  const { dependencies } = JSON.parse(readFileSync(join(dir, 'package.json')));
  const path = join(location, target);
  if (pkg.name !== name || pkg.version !== dependencies[name] || realpathSync(path) !== path ||
      hash('sha256', readFileSync(path)) !== sha256) throw new Error('Software verification failed.');
  return { path, pkg };
}

function linqFiles(root, dir) {
  const target = './bin/run.js';
  const { path, pkg } = entry(dir, '@linqapp/cli', target,
    'cf42f058ab23f43022018056dbe9fcc053daf161456a911bd0bc3e8848be9fc7');
  const expected = JSON.parse(readFileSync(join(root, 'patches/linq-cli-2.8.0.json')));
  if (pkg.bin.linq !== target || pkg.version !== expected.version ||
      hash('sha256', readFileSync(join(root, expected.patch))) !== expected.patchSha256 ||
      hash('sha256', readFileSync(join(dir, expected.file))) !== expected.sha256)
    throw new Error('The CLI version, patch or listener differs from the recorded installation.');
  return { dir, path, pkg };
}

function linq({ dir, path, pkg }) {
  const result = spawnSync(process.execPath, [path, '--version'], {
    cwd: dir, env: { HOME: dir, LINQ_TELEMETRY: '0', NO_UPDATE_NOTIFIER: '1' }, encoding: 'utf8',
  });
  if (result.status !== 0 || !result.stdout.startsWith(pkg.name + '/' + pkg.version + ' '))
    throw new Error('Cannot run the installed Linq CLI.');
  return path;
}

export class LinqSoftwareError extends Error {}

export function linqExecutable(root = checkout) {
  try {
    return verify('linq', root);
  } catch (cause) {
    throw new LinqSoftwareError(repair.linq, { cause });
  }
}

// The SDK exports ./v2/client only under the ESM import condition. Use its
// verified local URL so an ancestor copy can never satisfy a missing install.
// https://nodejs.org/api/packages.html#conditional-exports
function openCodeFiles(dir) {
  const target = './dist/v2/client.js';
  const { path, pkg } = entry(dir, '@opencode-ai/sdk', target,
    'e6472daf9077817e86079cecaeaf5abd44a3a0e9d4d9ccabba9e2712b0686807');
  if (pkg.exports['./v2/client'].import !== target) throw new Error('Unexpected OpenCode client export.');
  return { path };
}

async function openCode({ path }) {
  const { createOpencodeClient } = await import(pathToFileURL(path));
  const { session } = createOpencodeClient();
  if (!['get', 'messages', 'message', 'prompt'].every(key => typeof session[key] === 'function'))
    throw new Error('The client lacks the required session operations.');
  return createOpencodeClient;
}

export async function openCodeClientFactory(root = checkout) {
  try {
    return await verify('opencode', root);
  } catch (cause) {
    throw new Error(repair.opencode, { cause });
  }
}

/** Inspect only this installation, without downloads or account access. */
export async function inspectSoftware(id, root = checkout) {
  try {
    await verify(id, root);
    return { id, label: labels[id], ready: true };
  } catch {
    return { id, label: labels[id], ready: false };
  }
}

function install(cwd) {
  const env = platformEnvironment();
  for (const [name, value] of Object.entries(process.env))
    if (/^npm_config_(cache|offline|registry)$/i.test(name)) env[name] = value;
  const result = spawnSync('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund', '--no-update-notifier'],
    { cwd, env, stdio: 'ignore' });
  if (result.error || result.status !== 0)
    throw new Error('npm ci failed (' + (result.error?.code ?? result.signal ?? result.status) + ').', { cause: result.error });
}

/** Called only after setup has obtained approval to download the requested software. */
export async function prepareSoftware(id, root = checkout) {
  const review = await inspectSoftware(id, root);
  if (review.ready) return { ...review, reused: true };
  let dir;
  let step = 'copying the software requirements';
  try {
    const projectDir = project(id, root);
    dir = mkdtempSync(join(projectDir, '.install-'));
    for (const file of inputs) copyFileSync(join(projectDir, file), join(dir, file));
    step = 'npm ci';
    install(dir);
    if (id === 'linq') {
      step = 'applying the listener patch';
      const patch = join(realpathSync(root), 'node_modules/patch-package/index.js');
      const result = spawnSync(process.execPath, [patch, '--patch-dir', relative(dir, join(root, 'patches/linq-cli')),
        '--error-on-fail'], { cwd: dir, env: platformEnvironment(), stdio: 'ignore' });
      if (result.status !== 0) throw new Error('Linq patch failed.', { cause: result.error });
    }
    step = 'local verification';
    await verify(id, root, dir);
    step = 'activating the verified copy';
    // One same-filesystem rename switches readers without a gap. A running
    // listener or client may still be using the previous directory.
    symlinkSync(basename(dir), join(dir, 'next'));
    renameSync(join(dir, 'next'), join(projectDir, 'current'));
    return { ...review, ready: true, reused: false };
  } catch (cause) {
    const failure = new Error('Could not prepare ' + review.label + ' during ' + step +
      '. Check package access, permissions and free space, then retry npm run setup.', { cause });
    if (dir) {
      try { rmSync(dir, { recursive: true, force: true }); }
      catch (error) {
        failure.message += ' The incomplete copy also needs cleanup.';
        failure.cleanupError = error;
      }
    }
    throw failure;
  }
}

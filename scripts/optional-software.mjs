import { spawnSync } from 'node:child_process';
import { hash } from 'node:crypto';
import { copyFileSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, relative } from 'node:path';
import { command, quote, softwareCommand } from './setup-commands.mjs';
import { platformEnvironment } from './service-environment.mjs';

const checkout = join(import.meta.dirname, '..');
const software = { id: 'linq', label: 'Linq CLI' };
const repair = 'The Linq CLI is missing or needs repair. Review setup before starting the local listener.\n' +
  softwareCommand(['linq-listener']);
const inputs = ['package.json', 'package-lock.json'];

function project(root) {
  return join(realpathSync(root), 'optional', 'linq');
}

function verifyFiles(root, stage) {
  const projectDir = project(root);
  const path = stage ?? realpathSync(join(projectDir, 'current'));
  if (dirname(path) !== projectDir) throw new Error('Expected software in this project.');
  for (const file of inputs) {
    if (!readFileSync(join(path, file)).equals(readFileSync(join(projectDir, file))))
      throw new Error('The software requirements changed.');
  }
  // A CLI version check can succeed using the preview's ancestor @oclif/core.
  // The CLI lock has only required registry packages. Revisit on adding platform
  // variants, links or optional dependencies. See optional/README.md.
  const { packages } = JSON.parse(readFileSync(join(path, 'package-lock.json')));
  for (const [location, pkg] of Object.entries(packages)) {
    if (!location) continue;
    const manifest = join(path, location, 'package.json');
    if (realpathSync.native(manifest) !== manifest || JSON.parse(readFileSync(manifest)).version !== pkg.version)
      throw new Error('A local dependency differs from the reviewed installation.');
  }
  return linqFiles(path, root);
}

/** Status checks the selected files without running the CLI. */
export function linqSoftwareStatus() {
  try {
    verifyFiles(checkout);
    return { ...software, filesVerified: true };
  } catch {
    return { ...software, filesVerified: false, next: repair };
  }
}

// All local listeners share the same installation.
export function softwareAdvice({ connections }) {
  return connections.find(item => item.software?.next)?.software.next ?? '';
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

function linqFiles(dir, root) {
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

const linqCommands = {
  'linq-listener': ['webhooks:listen'],
  'linq-contacts': ['login', 'phonenumbers', 'contacts:list', 'contacts:add'],
};

// Check the selected feature on reuse. A replacement must serve both roles.
function linq({ dir, path, pkg }, features = Object.keys(linqCommands)) {
  const env = { HOME: dir, LINQ_TELEMETRY: '0', NO_UPDATE_NOTIFIER: '1' };
  const result = spawnSync(process.execPath, [path, '--version'], { cwd: dir, env, encoding: 'utf8' });
  if (result.status !== 0 || !result.stdout.startsWith(pkg.name + '/' + pkg.version + ' '))
    throw new Error('Cannot run the installed Linq CLI.');
  const commands = features.flatMap(id => linqCommands[id]);
  const check = join(import.meta.dirname, 'check-linq-commands.mjs');
  const loaded = spawnSync(process.execPath, [check, path, ...commands], { cwd: dir, env, stdio: 'ignore' });
  if (loaded.status !== 0) throw new Error('Cannot load the selected Linq commands.');
  return path;
}

// The shell may have no Node on PATH. Use the same runtime and verified
// program as the installation check. https://nodejs.org/api/process.html#processexecpath
export function contactInstructions() {
  const { path } = verifyFiles(checkout);
  const cli = quote(process.execPath) + ' ' + quote(path);
  return [
    'Use the profile for this line. If you need to sign in, enter your token at the login prompt.',
    cli + ' login', 'Check the assigned numbers and allowed contacts.',
    cli + ' phonenumbers', cli + ' contacts list',
    'To add a contact, see docs/linq.md. The contact must text the shared line first.',
  ].join('\n');
}

export class LinqSoftwareError extends Error {
  // The receipt survives software-only repair. Status checks today's files separately.
  startupIssue = `The listener failed its Linq CLI check at startup. Once ${command('setup', '--software-only')} ` +
    `confirms the listener software is ready, restart with ${command('stop')} and ${command('start')}. Check ${command('status')}.`;
}

export function linqExecutable(root = checkout) {
  try {
    return linq(verifyFiles(root), ['linq-listener']);
  } catch (cause) {
    throw new LinqSoftwareError(repair, { cause });
  }
}

// Check the selected features without downloads or account access.
export function inspectLinq({ root = checkout, features } = {}) {
  try {
    linq(verifyFiles(root), features);
    return { ...software, ready: true };
  } catch {
    return { ...software, ready: false };
  }
}

// Only process outcomes and our own remedies may reach setup. npm can include
// private registry URLs in its diagnostics. See optional/README.md.
class InstallerError extends Error {
  constructor(result, remedy) {
    const outcome = result.error?.code ?? result.signal ?? 'exit ' + result.status;
    super(' (' + outcome + '). ' + remedy, { cause: result.error });
  }
}

function install(cwd) {
  const env = platformEnvironment();
  for (const [name, value] of Object.entries(process.env))
    if (/^npm_config_(cache|offline|registry)$/i.test(name)) env[name] = value;
  const result = spawnSync('npm', ['ci', '--json', '--ignore-scripts', '--no-audit', '--no-fund', '--no-update-notifier'],
    { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  if (!result.error && result.status === 0) return;
  let code;
  if (!result.error && !result.signal) {
    try { code = JSON.parse(result.stdout)?.error?.code; }
    catch { /* npm can fail before it enables JSON output. */ }
  }
  throw new InstallerError(result, code === 'ENOTCACHED'
    ? 'npm is offline and its cache lacks a required package. Use a populated cache or allow registry access before retrying setup.'
    : 'Check package access, permissions, free space and the private npm log before retrying setup.');
}

/** Called only after setup has obtained approval to download the requested software. */
export function prepareLinq(root = checkout) {
  const review = inspectLinq({ root });
  if (review.ready) return { ...review, reused: true };
  // Help and software review run before JOBBER_HOME validation. Load the
  // synchronous ownership module only for an approved checkout install.
  // https://nodejs.org/api/modules.html#loading-ecmascript-modules-using-require
  const ownership = root === checkout && createRequire(import.meta.url)('./generated-files.mjs');
  let dir;
  let step = 'the initial file copy';
  try {
    const projectDir = project(root);
    dir = mkdtempSync(join(projectDir, '.install-'));
    for (const file of inputs) copyFileSync(join(projectDir, file), join(dir, file));
    step = 'npm ci';
    console.error('Installing ' + review.label + '…');
    install(dir);
    step = 'the listener patch';
    console.error('Applying the Linq listener patch…');
    const patch = join(realpathSync(root), 'node_modules/patch-package/index.js');
    const result = spawnSync(process.execPath, [patch, '--patch-dir', relative(dir, join(root, 'patches/linq-cli')),
      '--error-on-fail'], { cwd: dir, env: platformEnvironment(), stdio: 'ignore' });
    if (result.error || result.status !== 0)
      throw new InstallerError(result, 'Check the base dependencies and matching Linq patch files before retrying setup.');
    step = 'local verification';
    console.error('Verifying ' + review.label + '…');
    linq(verifyFiles(root, dir));
    step = 'activation';
    // One same-filesystem rename switches readers without a gap. A running
    // listener may still be using the previous directory.
    symlinkSync(basename(dir), join(dir, 'next'));
    renameSync(join(dir, 'next'), join(projectDir, 'current'));
  } catch (cause) {
    const detail = cause instanceof InstallerError ? cause.message
      : '. Check the installation files, permissions and free space, then retry setup.';
    const failure = new Error('Could not prepare ' + review.label + ' during ' + step + detail, { cause });
    if (dir) {
      try { rmSync(dir, { recursive: true, force: true }); }
      catch (error) {
        failure.message += ' The incomplete copy also needs cleanup.';
        failure.cleanupError = error;
      }
    }
    throw failure;
  }
  // The activation succeeded. A failure recording ownership must never
  // remove software already visible through the current link.
  if (ownership) ownership.generatedFiles().record([dir, ownership.linqLink]);
  return { ...review, ready: true, reused: false };
}

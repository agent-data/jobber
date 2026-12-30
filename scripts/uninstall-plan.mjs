import { spawnSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { checkPrivate } from '../models/private-files.mjs';
import { app, evidence, generatedFiles, identity, inspect, packages, buildOutputs, buildCaches, workflow, eve } from './generated-files.mjs';
import { home, runtimeRecord } from './runtime-record.mjs';
import { loginManager } from './login.mjs';

const base = join(homedir(), '.jobber');
const record = join(base, 'installation');
const launcher = join(homedir(), '.local/bin/jobber');

function selectedInstallation() {
  for (const path of new Set([base, home])) {
    checkPrivate(path, true);
    if (realpathSync(path) !== path || path === app || path.startsWith(app + sep))
      throw new Error('Reconnect the original private home and application.');
  }
  for (const path of [record, join(home, 'installation-tools'), join(home, 'config.json'), join(home, '.env')])
    checkPrivate(path);
  const [source, data, state, copy, command] = readFileSync(record, 'utf8').split('\n');
  if (source !== app || data !== home || state !== 'installed')
    throw new Error('Check the selected application and private home.');
  return { copy, command };
}

function matchingLauncher(command) {
  const info = inspect(launcher);
  return info?.isFile() && info.nlink === 1n && info.uid === BigInt(process.getuid()) &&
    command === 'launcher ' + identity(info) && realpathSync(launcher) === launcher &&
    readFileSync(launcher).equals(readFileSync(join(app, 'scripts/jobber')));
}

// The installer fetches a single detached commit without refs. Inspect the
// original root, including unreachable history and ignored files. No implicit
// index refresh, inherited overrides, transports or configured filter commands.
// https://git-scm.com/docs/git-status/2.39.0#_background_refresh
function cleanDownload(revision, generated) {
  const dir = join(app, '.git');
  if (!inspect(dir)?.isDirectory() || !inspect(join(dir, 'config'))?.isFile() ||
      ['commondir', 'worktrees', 'objects/info/alternates'].some(name => inspect(join(dir, name)))) return false;
  const git = (...args) => {
    const result = spawnSync('git', ['--no-optional-locks', '--git-dir=' + dir, '--work-tree=' + app,
      '-c', 'core.fsmonitor=false', ...args], { cwd: app, encoding: 'utf8',
      env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_ALLOW_PROTOCOL: '' } });
    if (result.status !== 0 || result.stderr) throw new Error('Unverified checkout.');
    return result.stdout;
  };
  try {
    const keys = git('config', '--file', join(dir, 'config'), '--no-includes', '--name-only', '--list');
    if (keys.trim().split('\n').some(key => !/^core\.(repositoryformatversion|filemode|bare|logallrefupdates|ignorecase|precomposeunicode)$/.test(key))) return false;
    if (git('worktree', 'list', '--porcelain', '-z') !== 'worktree ' + app + '\0HEAD ' + revision + '\0detached\0\0' ||
        git('for-each-ref', '--count=1', '--format=%(objectname)')) return false;
    const files = git('ls-files', '-z', '-v', '--cached', '--others', '--directory').split('\0');
    if (!files.every(item => !item || item.startsWith('H ') ||
      item.startsWith('? ') && generated.has(resolve(app, item.slice(2))))) return false;
    return !git('status', '--porcelain=v1', '-uno', '-z') &&
      !git('fsck', '--connectivity-only', '--unreachable', '--no-progress', revision);
  } catch { return false; }
}

export async function removalPlan({ full }) {
  const { copy, command } = selectedInstallation();
  const runtime = runtimeRecord();
  const login = loginManager(home);
  const stop = [runtime && runtime.state !== 'stopped' ? 'Jobber and background services' : 'Jobber is stopped',
    login.installed ? 'Startup at login   ' + login.file : login.supported ? 'No startup at login' : 'Startup at login unavailable'];
  const remove = [], keep = [];
  const data = full ? remove : keep;
  if (inspect(launcher)) {
    if (matchingLauncher(command)) remove.push({ path: launcher, label: 'Jobber command' });
    else keep.push({ path: launcher, label: 'Changed or unverified command' });
  }
  const generated = generatedFiles();
  const verified = new Set();
  if (generated.matches(packages) && buildCaches.every(path => !inspect(path) || generated.matches(path)))
    verified.add(packages);
  for (const path of buildOutputs) {
    if (path === eve && inspect(workflow)) continue;
    if (generated.matches(path)) verified.add(path);
  }
  const download = /^downloaded ([a-f0-9]{40}) (\d+:\d+)$/.exec(copy);
  if (download && identity(inspect(app)) === download[2] && cleanDownload(download[1], verified))
    remove.push({ path: app, label: 'Downloaded application' });
  else {
    const reason = copy?.startsWith('checkout ') ? 'Existing checkout' :
      download ? 'Changed or shared download' : 'Unverified application';
    keep.push({ path: app, label: reason + ' (may contain private files)' });
    for (const path of verified)
      remove.push({ path, label: path === packages ? 'Installed packages' : 'Generated build' });
  }
  for (const [name, label] of [['config.json', 'Settings'], ['.env', 'Saved keys'], ['workspace', 'Workspace']]) {
    const path = join(home, name);
    if (inspect(path)) data.push({ path, label });
  }
  remove.push({ path: join(home, 'installation-tools'), label: 'Tool locations' });
  if (inspect(evidence)) remove.push({ path: evidence, label: 'Software record' });
  return { app, home, record, full, stop, remove, keep };
}

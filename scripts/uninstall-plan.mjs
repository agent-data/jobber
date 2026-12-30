import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, readlinkSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { checkPrivate } from '../models/private-files.mjs';
import { app, administration, evidence, tools, generatedFiles, identity, inspect, packages, buildOutputs, buildCaches, workflow, eve } from './generated-files.mjs';
import { home, runtimeRecord, receiptPath } from './runtime-record.mjs';
import { ownedProcess } from './process-identity.mjs';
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
  const dir = administration;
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

async function serviceReview(runtime) {
  const login = loginManager(home);
  const stop = [];
  if (!runtime || runtime.state === 'stopped') stop.push('No active Jobber services recorded.');
  else {
    const services = [['Scheduler', runtime.scheduler], ['Eve', runtime.eve],
      ['Managed Hindsight', runtime.hindsight], ['PostgreSQL', runtime.postgres],
      ...(runtime.telegram ?? []).map(item => ['Telegram polling', item])];
    for (const [name, service] of services) {
      if (service?.process && ownedProcess(service.process, receiptPath)) stop.push(name);
    }
    if (!stop.length) stop.push('Check incomplete shutdown before removing files.');
  }
  if (runtime?.linqListeners?.length || runtime?.listener) {
    const { ownedListeners } = await import('./linq-runtime.mjs');
    if (ownedListeners(runtime).some(item => !item.removal))
      stop.push('Managed Linq listener and subscription (remote cleanup checked only after approval)');
  }
  stop.push(login.installed ? 'Startup at login   ' + login.file :
    login.supported ? 'No startup at login' : 'Startup at login unavailable');
  return stop;
}

// Private data may contain a separate checkout. Inspect directory entries
// only, never file bodies or link targets. Keep a mount or repository intact.
function containsOtherStorage(path, device) {
  for (const child of readdirSync(path, { withFileTypes: true })) {
    if (child.name === '.git') return true;
    if (!child.isDirectory()) continue;
    const dir = join(path, child.name);
    if (inspect(dir)?.dev !== device || containsOtherStorage(dir, device)) return true;
  }
  return false;
}

export async function removalPlan({ full }) {
  const { copy, command } = selectedInstallation();
  const runtime = runtimeRecord();
  const stop = await serviceReview(runtime);
  const { readSettingsFile, previewSettings, defaults } = await import('./settings.mjs');
  const saved = readSettingsFile();
  const { values } = previewSettings(saved);
  const standard = defaults();
  const remove = [], keep = [];
  const data = full ? remove : keep;
  if (inspect(launcher)) {
    if (matchingLauncher(command)) remove.push({ path: launcher, label: 'Jobber command' });
    else keep.push({ path: launcher, label: 'Changed or unverified command' });
  }
  const generated = generatedFiles();
  const verified = new Set();
  if (generated.exclusive) verified.add(evidence);
  if (generated.matches(packages) && buildCaches.every(path => !inspect(path) || generated.matches(path)))
    verified.add(packages);
  const native = inspect(eve)?.isDirectory() ? inspect(workflow) : undefined;
  const binding = native?.isSymbolicLink() && runtime?.workflowData === values.runtime.workflowData &&
    resolve(eve, readlinkSync(workflow)) === runtime.workflowData;
  if (native && !binding) {
    const actual = native.isDirectory() && workflow === values.runtime.workflowData;
    (actual ? data : keep).push({ path: workflow, label: actual ? 'Local conversations' : 'Unverified Workflow storage' });
  }
  for (const path of buildOutputs) {
    if (path === eve && native && !binding) continue;
    if (generated.matches(path)) verified.add(path);
  }
  const download = /^downloaded ([a-f0-9]{40}) (\d+:\d+)$/.exec(copy);
  if (download && identity(inspect(app)) === download[2] &&
      generated.matches(administration) && cleanDownload(download[1], verified))
    remove.push({ path: app, label: 'Downloaded application' });
  else {
    const reason = generated.shared ? 'Shared application' : copy?.startsWith('checkout ') ? 'Existing checkout' :
      download ? 'Changed or shared download' : 'Unverified application';
    keep.push({ path: app, label: reason + ' (may contain private files)' });
    for (const path of verified)
      remove.push({ path, label: path === packages ? 'Installed packages' :
        path === evidence ? 'Generated file record' : 'Generated build' });
  }
  const files = [['config.json', 'Settings'], ['.env', 'Saved keys'], ['connection.json', 'Assistant access'],
    ['runtime.json', 'Service records'], ['runtime-operation.json', 'Operation record'], ['linq-enrollment.json', 'Linq enrollment']];
  for (const name of readdirSync(home))
    if (/^(scheduler-worker\.\d+|telegram-[a-f0-9]+-[a-f0-9]{12})\.json$/.test(name)) files.push([name, 'Worker record']);
  for (const [name, label] of files) {
    const path = join(home, name);
    if (!inspect(path)) continue;
    checkPrivate(path);
    data.push({ path, label });
  }
  const stores = [[standard.workspace, values.workspace, 'Workspace'],
    [standard.runtime.workflowData, values.runtime.workflowData, 'Conversations'],
    [standard.hindsight.pg0Home, values.hindsight.pg0Home, 'Local memory, schedules and pending updates'],
    [standard.hindsight.cache, values.hindsight.cache, 'Local model files'],
    [join(home, 'logs'), null, 'Service logs'], [join(home, 'linq-listener'), null, 'Listener records']];
  const device = inspect(home).dev;
  for (const [path, selected, label] of stores) {
    if (selected && path !== selected && selected !== workflow)
      keep.push({ path: selected, label: label + ' (custom location)' });
    const info = inspect(path);
    if (!info) continue;
    const owned = info.isDirectory() && realpathSync(path) === path && info.uid === BigInt(process.getuid()) &&
      info.dev === device && (!selected || selected === path) && !app.startsWith(path + sep) && app !== path &&
      (!full || !containsOtherStorage(path, device));
    (owned ? data : keep).push({ path, label: label + (owned ? '' : ' (unverified)') });
  }
  if (inspect(join(home, 'installation-tools'))) remove.push({ path: join(home, 'installation-tools'), label: 'Tool locations' });
  const privateTools = generatedFiles(home);
  for (const [name, label] of [['node', 'Private Node and npm'], ['uv', 'Private uv'], ['python', 'Private Python'],
    ['hindsight/venv', 'Hindsight environment']]) {
    const path = join(home, name);
    if (!inspect(path)) continue;
    if (privateTools.matches(path)) remove.push({ path, label });
    else keep.push({ path, label: label + ' (unverified)' });
  }
  if (privateTools.exclusive) remove.push({ path: tools, label: 'Private software record' });
  for (const [label, override] of [['Hindsight sign-in', process.env.HINDSIGHT_API_LLM_CHATGPT_HOME],
    ['Codex home', process.env.CODEX_HOME]]) {
    if (!override) continue;
    const path = override.startsWith('~/') ? join(homedir(), override.slice(2)) : resolve(home, override);
    if (remove.some(item => path === item.path || path.startsWith(item.path + sep)))
      keep.push({ path, label });
  }
  for (const item of [...remove]) {
    if (keep.some(({ path }) => item.path === path || path.startsWith(item.path + sep))) {
      remove.splice(remove.indexOf(item), 1);
      keep.push({ ...item, label: item.label + ' (contains protected files)' });
    }
  }
  return { app, home, record, full, stop, remove, keep };
}

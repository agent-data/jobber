import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, readlinkSync, realpathSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { savedDestinations } from '../notifications/destination.mjs';
import { cloudOverrides, connections, connectionPath } from '../models/connections.mjs';
import { checkPrivate } from '../models/private-files.mjs';
import { app, administration, evidence, tools, generatedFiles, identity, inspect,
  linq, linqLink, packages, buildOutputs, buildCaches, workflow, eve, writer, reserveWriter } from './generated-files.mjs';
import { home, runtimeRecord, receiptPath, readOwnership } from './runtime-record.mjs';
import { ownedProcess } from './process-identity.mjs';
import { loginManager } from './login.mjs';
import { receiverFiles } from './receiver.mjs';
import { generatedChannels } from './channel-build.mjs';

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
function reviewedDownload(revision, generated) {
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
    // Capture before the final Git checks. Never re-enumerate the root
    // for deletion, or a later addition could silently join the review.
    const children = readdirSync(app).sort().map(name => join(app, name)).filter(path => path !== writer)
      .map(path => {
        const info = inspect(path);
        return { path, identity: identity(info), changed: info.ctimeNs };
      });
    const files = git('ls-files', '-z', '-v', '--cached', '--others', '--directory').split('\0');
    if (!files.every(item => !item || item.startsWith('H ') ||
      item.startsWith('? ') && generated.has(resolve(app, item.slice(2))))) return false;
    return !git('status', '--porcelain=v1', '-uno', '-z') &&
      !git('fsck', '--connectivity-only', '--unreachable', '--no-progress', revision) && children;
  } catch { return false; }
}

async function serviceReview(runtime) {
  const login = loginManager(home, { removal: true });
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
  let pendingLinq = false;
  if (runtime?.linqListeners?.length || runtime?.listener) {
    const { ownedListeners, needsRemovalCheck } = await import('./linq-runtime.mjs');
    pendingLinq = ownedListeners(runtime).some(needsRemovalCheck);
    if (pendingLinq) stop.push('Managed Linq listener and subscription (remote cleanup checked only after approval)');
  }
  stop.push(login.installed ? 'Startup at login   ' + login.file :
    login.supported ? 'No startup at login' : 'Startup at login unavailable');
  return { login, stop, pendingLinq };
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

function ownedDirectory(path, device, full) {
  const info = inspect(path);
  return info?.isDirectory() && realpathSync(path) === path && info.uid === BigInt(process.getuid()) &&
    info.dev === device && !app.startsWith(path + sep) && app !== path &&
    (!full || !containsOtherStorage(path, device));
}

// pg0 permits other named instances and a separate data directory. A
// matching root alone never grants authority over either one.
function managedInstance(runtime, path) {
  const postgres = runtime?.postgres;
  const data = join(path, 'data');
  if (postgres?.instance !== 'jobber' || postgres.mode !== 'managed' || postgres.dataDirectory !== data ||
      !inspect(data)?.isDirectory()) return false;
  const instance = readOwnership(join(path, 'instance.json'));
  const password = join(path, 'bootstrap.password');
  checkPrivate(password);
  return instance?.data_dir === data && instance.username === 'postgres' && instance.database === 'hindsight' &&
    inspect(password)?.isFile() && instance.password === readFileSync(password, 'utf8');
}

// Only fixed, path-free instructions are safe for terminal display.
export class UninstallInputIssue extends Error {}

// See docs/storage.md#uninstall-preview. Only resolve known roots. A link
// outside a removal tree can put the owner's actual files inside that tree.
function sharedStorage({ saved, savedEnvironment, launchShell, standard, values, runtime }) {
  const user = homedir();
  const defaultGrant = join(user, '.hindsight/chatgpt');
  const paths = new Set(['.codex', '.claude', '.claude.json', '.agents/skills', '.config',
    '.cache/huggingface', '.openclaw', '.hermes', '.aws', '.aws/config', '.aws/credentials', '.aws/login/cache',
    '.azure', '.config/gcloud/application_default_credentials.json', '.hindsight/models', '.hindsight/xai_oauth.json'
  ].map(path => join(user, path)));
  paths.add(defaultGrant);
  const grant = value => {
    // Hindsight 1.3.1 strips whitespace before Path.expanduser(). The
    // admin command and managed server resolve relative paths from home.
    const path = value?.trim();
    if (!path) return defaultGrant;
    if (path === '~' || path.startsWith('~/')) return user + path.slice(1);
    if (path.startsWith('~')) throw new UninstallInputIssue(
      'Use an absolute path for a named user’s home in HINDSIGHT_API_LLM_CHATGPT_HOME. Check your shell and private .env, then retry.');
    return path;
  };
  const selectedGrant = grant(launchShell.HINDSIGHT_API_LLM_CHATGPT_HOME ?? savedEnvironment.HINDSIGHT_API_LLM_CHATGPT_HOME);
  const savedGrant = grant(savedEnvironment.HINDSIGHT_API_LLM_CHATGPT_HOME);
  paths.add(selectedGrant).add(savedGrant);
  const references = new Set(['CODEX_HOME', 'CODEX_SQLITE_HOME', 'CLAUDE_CONFIG_DIR', 'XDG_CONFIG_HOME',
    'OPENCLAW_STATE_DIR', 'OPENCLAW_CONFIG_PATH', 'HERMES_HOME', 'HF_HOME', 'HF_TOKEN_PATH',
    'HINDSIGHT_API_LLM_CODEX_HOME', 'HINDSIGHT_API_XAI_OAUTH_TOKEN_PATH', 'HINDSIGHT_API_LLM_CLAUDE_CODE_SETTINGS']);
  for (const { fields, memoryFields } of Object.values(connections))
    for (const name of [...fields, ...memoryFields]) if (connectionPath(name)) references.add(name);
  for (const name of Object.values(cloudOverrides).flat()) if (connectionPath(name)) references.add(name);
  // A saved cloud grant can mask a different shell path before uninstall
  // starts. Keep both locations without reading credentials or model files.
  for (const env of [launchShell, savedEnvironment])
    for (const key of references) if (env[key]) paths.add(env[key]);
  for (const { assistant } of saved.connections ?? []) {
    if (!assistant?.profile) continue;
    paths.add(assistant.profile);
    if (['claude', 'codex', 'opencode'].includes(assistant.app)) paths.add(dirname(assistant.profile));
  }
  for (const settings of [values.notifications, runtime?.notifications]) {
    for (const item of savedDestinations(settings)) {
      for (const path of [item.configDirectory, item.codexHome, item.sqliteHome, item.stateDirectory,
        item.configPath, item.directory]) if (path) paths.add(path);
    }
  }
  for (const source of [saved.hindsight, values.hindsight, runtime?.hindsight?.configuration,
    runtime?.postgres?.configuration]) {
    if (source?.cache) paths.add(source.cache);
    for (const key of ['python', 'pg0Home', 'pg0Installation'])
      if (source?.[key] && resolve(home, source[key]) !== standard.hindsight[key]) paths.add(source[key]);
  }
  if (values.workspace !== standard.workspace) paths.add(values.workspace);
  // A shell override can mask a saved store or disappear after launch.
  for (const path of [values.runtime.workflowData, saved.runtime?.workflowData, savedEnvironment.WORKFLOW_LOCAL_DATA_DIR,
    runtime?.workflowData]) {
    if (!path) continue;
    const directory = resolve(home, path);
    if (directory !== standard.runtime.workflowData && directory !== workflow) paths.add(directory);
  }

  const roots = new Set();
  function addRoot(absolute) {
    roots.add(resolve(absolute));
    try { roots.add(realpathSync.native(absolute)); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  for (const path of paths) {
    if (path.startsWith('~/')) addRoot(user + path.slice(1));
    addRoot(isAbsolute(path) ? path : home + sep + path);
  }
  return {
    protects(path) {
      for (const root of roots) if (root === path || root.startsWith(path + sep)) return true;
      return false;
    },
    grantConflict: savedEnvironment.HINDSIGHT_API_LLM_CHATGPT_HOME !== undefined &&
      selectedGrant !== savedGrant,
  };
}

async function signOutOption(values, grantConflict) {
  const { hindsight } = values;
  if (hindsight.mode !== 'managed' || !hindsight.provider) return {};
  const uncertain = { signOutIssue: 'Hindsight sign-in unverified. Check the installed memory tools before removing them.' };
  if (grantConflict) return { signOutIssue: 'Hindsight sign-in paths differ. Keep both logins or check the saved and current locations before signing out.' };
  try {
    const { readManagedGeneration } = await import('./managed-memory.mjs');
    const info = readManagedGeneration(hindsight);
    if (!info.chatgpt) return {};
    if (info.version !== '1.3.1') return uncertain;
    const { memoryGrantStatus } = await import('./setup-memory.mjs');
    const { signedIn, clientId, subject } = memoryGrantStatus(hindsight.python, { forRemoval: true });
    if (signedIn === null || signedIn && (!clientId || !subject)) return uncertain;
    return signedIn ? { signOut: { python: hindsight.python, clientId, subject } } : {};
  } catch {
    return hindsight.provider === 'chatgpt' ? uncertain : {};
  }
}

function reviewApplication({ copy, full, values, runtime, data, keep, remove, reservation, protects }) {
  if (protects(app)) {
    keep.push({ path: app, label: 'Application contains protected files' });
    return;
  }
  if (reservation && !reservation.held()) throw new Error('The application reservation changed. Retry uninstall.');
  if (!reservation && inspect(writer)) {
    keep.push({ path: app, label: 'Application update in progress or interrupted (may contain private files)' });
    return;
  }
  const generated = generatedFiles();
  const verified = new Set();
  if (generated.exclusive) {
    verified.add(evidence);
    for (const channel of generatedChannels(app, values.connections)) verified.add(channel);
  }
  if (generated.matches(packages) && buildCaches.every(path => !inspect(path) || generated.matches(path)))
    verified.add(packages);
  if (generated.exclusive && inspect(linq)?.isDirectory() && realpathSync(linq) === linq) {
    const selected = generated.matches(linqLink) && readlinkSync(linqLink);
    for (const name of readdirSync(linq)) {
      if (!/^\.install-[a-zA-Z0-9]{6}$/.test(name)) continue;
      const path = join(linq, name);
      if (generated.matches(path) && (selected || !inspect(linqLink))) {
        if (name === selected) verified.add(linqLink);
        verified.add(path);
      }
    }
  }
  const native = inspect(eve)?.isDirectory() ? inspect(workflow) : undefined;
  const binding = native?.isSymbolicLink() && runtime?.workflowData === values.runtime.workflowData &&
    resolve(eve, readlinkSync(workflow)) === runtime.workflowData;
  if (native && !binding) {
    const actual = workflow === values.runtime.workflowData && runtime?.workflowData === workflow &&
      generated.exclusive && ownedDirectory(workflow, inspect(app).dev, full);
    (actual ? data : keep).push({ path: workflow, label: actual ? 'Local conversations' : 'Unverified Workflow storage' });
  }
  for (const path of buildOutputs) {
    if (path === eve && native && !binding) continue;
    if (generated.matches(path)) verified.add(path);
  }
  // A pre-existing cache can protect .eve. On full removal unlink only
  // this installation's verified Workflow binding. Its store is reviewed
  // independently. See https://eve.dev/docs/guides/deployment/workflow-worlds#use-the-local-world
  if (full && binding && generated.exclusive && !verified.has(eve))
    remove.push({ path: workflow, label: 'Workflow link' });
  const download = /^downloaded ([a-f0-9]{40}) (\d+:\d+)$/.exec(copy);
  const children = download && identity(inspect(app)) === download[2] && generated.matches(administration) &&
    reviewedDownload(download[1], reservation ? new Set([...verified, writer]) : verified);
  if (children) remove.push({ path: app, label: 'Downloaded application', children });
  else {
    const reason = generated.shared ? 'Shared application' : copy?.startsWith('checkout ') ? 'Existing checkout' :
      download ? 'Changed or shared download' : 'Unverified application';
    keep.push({ path: app, label: reason + ' (may contain private files)' });
    for (const path of verified)
      remove.push({ path, label: path === packages ? 'Installed packages' :
        path === evidence ? 'Generated file record' : path.startsWith(linq + sep) ? 'Linq CLI' : 'Generated build' });
  }
}

function reviewPrivateFiles({ full, standard, values, runtime, data, keep, remove, protects }) {
  const files = [['config.json', 'Settings'], ['.env', 'Saved keys'], ['connection.json', 'Assistant access'],
    ['runtime.json', 'Service records'], ['runtime-operation.json', 'Operation record'], ['linq-enrollment.json', 'Linq enrollment']];
  const receivers = receiverFiles(home, values.notifications);
  for (const name of readdirSync(home)) {
    if (/^(claude-channel|mcp-events)(-[a-f0-9]{64})?\.json$/.test(name)) {
      const path = join(home, name);
      let matches = false;
      try {
        checkPrivate(path);
        matches = receivers.has(path) && readFileSync(path, 'utf8') === receivers.get(path);
      } catch { /* Preserve unreadable or unowned files. */ }
      (matches ? data : keep).push({ path, label: matches ? 'Prepared receiver' : 'Unverified receiver' });
    }
    if (/^(scheduler-worker\.\d+|telegram-[a-f0-9]+-[a-f0-9]{12})\.json$/.test(name)) files.push([name, 'Worker record']);
  }
  for (const [name, label] of files) {
    const path = join(home, name);
    if (!inspect(path)) continue;
    checkPrivate(path);
    data.push({ path, label });
  }
  const stores = [[standard.workspace, values.workspace, 'Workspace'],
    [standard.runtime.workflowData, values.runtime.workflowData, 'Conversations'],
    [join(home, 'logs'), null, 'Service logs'], [join(home, 'linq-listener'), null, 'Listener records']];
  const device = inspect(home).dev;
  for (const [path, selected, label] of stores) {
    if (selected && path !== selected && selected !== workflow)
      keep.push({ path: selected, label: label + ' (custom location)' });
    const info = inspect(path);
    if (!info) continue;
    if (protects(path)) {
      keep.push({ path, label: label + ' (contains protected files)' });
      continue;
    }
    const owned = (!selected || selected === path) && ownedDirectory(path, device, full);
    (owned ? data : keep).push({ path, label: label + (owned ? '' : ' (unverified)') });
  }
  const pg = standard.hindsight.pg0Home;
  const instance = join(pg, 'instances/jobber');
  let privateInstallation = false;
  const database = 'Local memory, schedules and pending updates';
  if (values.hindsight.pg0Home !== pg) keep.push({ path: values.hindsight.pg0Home, label: database + ' (custom storage)' });
  if (inspect(pg)) {
    if (values.hindsight.pg0Home === pg && runtime?.postgres?.configuration?.pg0Home === pg &&
        !protects(instance) && ownedDirectory(instance, device, full) && managedInstance(runtime, instance)) {
      data.push({ path: instance, label: database });
      const siblings = readdirSync(join(pg, 'instances')).filter(name => name !== 'jobber');
      for (const name of siblings)
        keep.push({ path: join(pg, 'instances', name), label: 'Other database instance' });
      privateInstallation = !siblings.length && runtime.postgres.configuration.pg0Installation === standard.hindsight.pg0Installation;
    } else keep.push({ path: pg, label: 'Unverified local database storage' });
  }
  const { cache, python, pg0Installation } = values.hindsight;
  if (inspect(cache) || cache !== standard.hindsight.cache)
    keep.push({ path: cache, label: 'Hugging Face cache and shared credentials' });
  if (python !== standard.hindsight.python) keep.push({ path: python, label: 'Existing Python' });
  const privateTools = generatedFiles(home);
  if (privateInstallation && pg0Installation === standard.hindsight.pg0Installation && !protects(pg0Installation) && privateTools.matches(pg0Installation))
    remove.push({ path: pg0Installation, label: 'Private PostgreSQL software' });
  else if (inspect(pg0Installation) || pg0Installation !== standard.hindsight.pg0Installation)
    keep.push({ path: pg0Installation, label: 'Shared or unverified PostgreSQL installation' });
  if (inspect(join(home, 'installation-tools'))) remove.push({ path: join(home, 'installation-tools'), label: 'Tool locations' });
  for (const [name, label] of [['node', 'Private Node and npm'], ['uv', 'Private uv'], ['python', 'Private Python'],
    ['hindsight/venv', 'Hindsight environment']]) {
    const path = join(home, name);
    if (!inspect(path)) continue;
    if (!protects(path) && privateTools.matches(path)) remove.push({ path, label });
    else keep.push({ path, label: label + ' (unverified)' });
  }
  if (privateTools.exclusive) remove.push({ path: tools, label: 'Private software record' });
}

// Both dry runs and the final confirmation use this exact scope. The
// caller owns the installation locator, which is finalized after removal.
export async function removalPlan({ full, checkSignIn = full }, reservation) {
  const { copy, command } = selectedInstallation();
  const runtime = runtimeRecord();
  const { stop, login, pendingLinq } = await serviceReview(runtime);
  const { readSettingsFile, previewSettings, defaults, savedEnvironment, launchShell } = await import('./settings.mjs');
  const saved = readSettingsFile();
  const { values } = previewSettings(saved);
  const standard = defaults();
  const remove = [], keep = [];
  const data = full ? remove : keep;
  if (inspect(launcher)) {
    if (matchingLauncher(command)) remove.push({ path: launcher, label: 'Jobber command' });
    else keep.push({ path: launcher, label: 'Changed or unverified command' });
  }
  const { protects, grantConflict } = sharedStorage({ saved, savedEnvironment, launchShell, standard, values, runtime });
  reviewApplication({ copy, full, values, runtime, data, keep, remove, reservation, protects });
  reviewPrivateFiles({ full, standard, values, runtime, data, keep, remove, protects });
  for (const item of [...remove]) {
    if (protects(item.path) || keep.some(({ path }) => item.path === path || path.startsWith(item.path + sep))) {
      remove.splice(remove.indexOf(item), 1);
      keep.push({ ...item, label: item.label + ' (contains protected files)' });
    }
  }
  // Atomic configuration and credential saves can also change the authority
  // to stop or disconnect a service when the owner is keeping their files.
  const roots = [app, home, record, join(home, 'config.json'), join(home, '.env')].map(path => {
    const entry = inspect(path);
    return entry && identity(entry);
  });
  for (const item of remove) item.identity = identity(inspect(item.path));
  return { app, home, record, launcher, copy, roots, full, stop, remove, keep, runtime, login, pendingLinq,
    ...(checkSignIn ? await signOutOption(values, grantConflict) : {}) };
}

// Hold only across the final approved recheck and application removal.
// Declines and previews never reserve the checkout.
export function reserveApplication(plan) {
  if (plan.remove.some(({ path }) => path === app || path.startsWith(app + sep)))
    return reserveWriter(plan.roots[0]);
}

// The service manager and worker replace their own receipts during shutdown.
// Compare the approved scope again after those changes, before any deletion.
export async function recheckRemoval(plan, { stopped = false, reservation } = {}) {
  // A declined logout gives us no reason to re-read the local account.
  const next = await removalPlan({ full: plan.full, checkSignIn: Boolean(plan.logout) }, reservation);
  if (reservation && !reservation.held()) throw new Error('The application reservation changed. Retry uninstall.');
  function reviewed(current) {
    const { roots, remove, stop, runtime, signOut } = current;
    return { roots, signOut: plan.logout ? signOut : undefined, stop: stopped ? undefined : stop, start: runtime?.startedAt,
      remove: remove.map(item => stopped && [receiptPath, runtime?.scheduler?.receipt,
        ...(runtime?.telegram ?? []).map(bot => bot.receipt)].includes(item.path) ? item.path : item) };
  }
  const { login, runtime } = next;
  if (stopped && (next.pendingLinq || login.installed || login.active || login.pending || runtime && runtime.state !== 'stopped'))
    throw new Error('Verify that Jobber, managed listeners and startup at login are stopped before removing files.');
  if (!isDeepStrictEqual(reviewed(plan), reviewed(next)))
    throw new Error('The installation changed. Review uninstall again before removing files.');
  return next;
}

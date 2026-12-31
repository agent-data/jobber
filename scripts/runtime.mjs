import { acquireLock, checkPrivate, replacePrivate } from '../models/private-files.mjs';
import { previousLaunch } from './runtime-record.mjs';
import { generatedFiles, inspect } from './generated-files.mjs';
import { activation, activationTarget, connectionPassword, launchInputs, memoryAccess, readOwnership, receiptPath, runtimeRecord } from './activation.mjs';
import { verifyEvePatch } from './check-eve-patch.mjs';
import { loginManager, loginStatus } from './login.mjs';
import { command } from './setup-commands.mjs';
import { conversationNext, modelReadiness, showModelReadiness } from './model-readiness.mjs';
import { telegramRuntime, telegramStatus } from './telegram-runtime.mjs';
import { isDeepStrictEqual } from 'node:util';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, readlinkSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { checkManagedLaunch, generationEnvironment, managedPort, memoryReadiness } from './managed-memory.mjs';
import { defaults, eveEnvironment, home, launchShell, memoryKey, readSettingsFile, settings } from './settings.mjs';
import { buildSettings, serviceConnection, modelSettingsPath, modelSettingsReport, modelsFromSettings, readModelSettings } from '../models/settings.mjs';
import { databaseOperation, postmaster, storageSettings } from './postgres.mjs';
import { processIdentity, groupMembers, ownedProcess as inspectOwnedProcess } from './process-identity.mjs';
import { schedulerEnvironment, uvExecutable } from './service-environment.mjs';
import { softwareAdvice, linqSoftwareStatus } from './optional-software.mjs';
import { linqUpdateConnections } from '../notifications/destination.mjs';
import { connectionReview, receiverCredentials, selectedConnections } from './connections.mjs';
import { confirmLinqRemoval, ownedListeners, pendingListener, publicLinqStatus, refreshLinqStatus, startLinqConnections, stopLinqConnections } from './linq-runtime.mjs';
import { prepareScheduler, schedulerDatabaseUri } from '../scheduling/runtime.mjs';

const credentialPath = join(home, 'connection.json');
const lockPath = join(home, 'runtime-operation.json');
const readJson = path => JSON.parse(readFileSync(path, 'utf8'));
// Only a forked setup command has this advisory IPC channel. Readiness
// remains owned by the runtime even if its terminal goes away.
// https://nodejs.org/api/process.html#processsendmessage-sendhandle-options-callback
let lastStage;
function stage(id) {
  if (process.connected && id !== lastStage) {
    lastStage = id;
    process.send(id, () => {});
  }
}

function saveReceipt(receipt) {
  replacePrivate(receiptPath, JSON.stringify(receipt, null, 2) + '\n');
}
const ownedProcess = identity => inspectOwnedProcess(identity, receiptPath);
function createPassword() {
  if (existsSync(credentialPath)) return connectionPassword();
  const password = randomBytes(32).toString('base64url');
  writeFileSync(credentialPath, JSON.stringify({ password }) + '\n', { flag: 'wx', mode: 0o600 });
  return password;
}
function authorization(password = connectionPassword()) { return `Basic ${Buffer.from(`jobber-local:${password}`).toString('base64')}`; }
async function dailyWakeUp(url, method, auth) {
  const endpoint = new URL('/eve/v1/schedules/daily-wake-up', url);
  const response = await fetch(endpoint, { method, redirect: 'error', headers: { Authorization: auth } });
  if (!response.ok) {
    await response.body?.cancel();
    const error = new Error(`Wake-up ${method === 'POST' ? 'initialization' : 'read'} failed: HTTP ${response.status}. Inspect the Eve log.`);
    error.httpStatus = response.status;
    throw error;
  }
  const result = await response.json();
  if (result.outcome !== 'completed') throw new Error(`Wake-up operation ${result.outcome}: ${JSON.stringify(result.error ?? result.reason)}. Inspect the Eve log.`);
  return result.output;
}
function memoryHeaders(hindsight) {
  const key = memoryKey(hindsight.url);
  return key ? { Authorization: `Bearer ${key}` } : {};
}
async function health(service, path, headers) {
  // Match @vectorize-io/hindsight-eve 0.3.1 for external prefixes and older receipts.
  const url = service.url.trim().replace(/\/$/, '') + path;
  try {
    const response = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(10_000) });
    await response.arrayBuffer();
    return { healthy: response.ok, httpStatus: response.status };
  } catch (error) {
    if (error.cause?.code === 'ECONNREFUSED') return { healthy: false, error: 'Connection refused' };
    throw error;
  }
}
async function availablePort(port, service) {
  const server = createServer();
  return new Promise((resolve, reject) => {
    // Attribute the preflight error before a service receipt exists.
    // https://nodejs.org/api/net.html#serverlisten
    server.once('error', error => reject(error.code === 'EADDRINUSE'
      ? new Error(`${service} cannot use port ${port} (EADDRINUSE).`, { cause: error }) : error));
    server.listen(port, '127.0.0.1', () => {
      const selected = server.address().port;
      server.close(error => error ? reject(error) : resolve(selected));
    });
  });
}
function hindsightEnvironment(config, resolved) {
  const h = config.hindsight;
  return { ...generationEnvironment(h, resolved), HINDSIGHT_API_KEY: memoryKey(h.url),
    HINDSIGHT_API_EMBEDDINGS_LOCAL_MODEL: h.embeddingsModel,
    HINDSIGHT_API_EMBEDDINGS_LOCAL_FORCE_CPU: String(h.embeddingsForceCpu),
    HINDSIGHT_API_RERANKER_LOCAL_MODEL: h.rerankerModel,
    HINDSIGHT_API_RERANKER_LOCAL_FORCE_CPU: String(h.rerankerForceCpu),
    PG0_HOME: h.pg0Home, PG0_INSTALLATION_DIR: h.pg0Installation, HF_HOME: h.cache };
}
// Keep the installed environment unchanged on import, as in setup-memory.
// https://docs.python.org/3.12/using/cmdline.html#cmdoption-B
const pythonArgs = config => ['run', '--offline', '--no-project', '--python', config.hindsight.python, '--', 'python', '-B'];
async function prepareManagedDatabases(uri, managedMemory) {
  const { Client } = await import('pg');
  const client = new Client({ connectionString: uri, application_name: 'jobber-storage-prepare' });
  await client.connect();
  try {
    if (managedMemory) await client.query('CREATE EXTENSION IF NOT EXISTS vector');
    const found = await client.query("SELECT 1 FROM pg_database WHERE datname = 'jobber_scheduler'");
    // Native CREATE DATABASE cannot run inside a transaction. The runtime operation
    // lock serializes this local setup; each consumer owns its own later migrations.
    if (found.rows.length === 0) await client.query('CREATE DATABASE jobber_scheduler');
    const result = await client.query("SELECT oid, datname FROM pg_database WHERE datname IN ('hindsight', 'jobber_scheduler') ORDER BY datname");
    const extension = await client.query("SELECT extversion FROM pg_extension WHERE extname='vector'");
    return { databases: result.rows, ...(extension.rows.length ? { vectorVersion: extension.rows[0].extversion } : {}) };
  } finally { await client.end(); }
}

// Normal start owns launch, receipt and readiness. The isolated memory-only restart
// qualification reuses these operations; no additional public command is installed.
export async function startManagedMemory(appRoot, receipt, databaseUri, committed) {
  const config = { hindsight: receipt.hindsight.configuration };
  const endpoint = new URL(receipt.hindsight.url);
  const env = { ...(committed?.environment ?? hindsightEnvironment(config)), HINDSIGHT_API_DATABASE_URL: databaseUri };
  Object.assign(receipt.hindsight, await launch(uvExecutable(), [...pythonArgs(config), join(appRoot, 'scripts', 'hindsight.py'), '--host', '127.0.0.1', '--port', endpoint.port], env, home, join(home, 'logs', 'hindsight.log')));
  saveReceipt(receipt);
  await waitReady(receipt.hindsight, '/health/ready', memoryHeaders(receipt.hindsight), 'Starting memory...');
  receipt.hindsight.members = groupMembers(receipt.hindsight.process);
  if (committed?.generation) {
    receipt.inputs.generation = committed.generation;
    if (receipt.refresh) receipt.refresh = { id: receipt.refresh.id, state: 'ready' };
  }
  delete receipt.memoryIssue;
  saveReceipt(receipt);
}
export async function stopManagedMemory(receipt) { await stopGroup(receipt.hindsight); }
function databaseProcess(info) {
  const identity = postmaster(info.dataDirectory);
  if (!info.running && identity)
    throw new Error('PostgreSQL still has a process but its health query failed. Check psql and the private database log before retrying.');
  if (!info.running) return { ...info, process: null };
  if (!identity) throw new Error('The named pg0 instance reports running but its PostgreSQL process is absent.');
  return { ...info, process: identity };
}
const children = new WeakMap();
function stillStarting(service) {
  const child = children.get(service.process);
  return child ? child.exitCode === null && child.signalCode === null : Boolean(ownedProcess(service.process));
}
async function launch(file, args, env, cwd, log) {
  const fd = openSync(log, 'a', 0o600);
  const child = spawn(file, args, { cwd, env, detached: true, stdio: ['ignore', fd, fd] });
  closeSync(fd);
  await new Promise((resolve, reject) => { child.once('error', reject); child.once('spawn', resolve); });
  child.unref();
  const identity = processIdentity(child.pid);
  if (!identity) throw new Error(`Service exited immediately. Inspect ${log}.`);
  children.set(identity, child);
  return { process: identity, launcher: file, log };
}
async function waitReady(service, path, headers, message) {
  console.error(message);
  const deadline = performance.now() + 300_000;
  for (;;) {
    if (performance.now() >= deadline) throw new Error(`Readiness timed out. Inspect ${service.log} and check status.`);
    if (service.process && !stillStarting(service)) throw new Error(`Service exited before readiness. Inspect ${service.log}. Run ${command('stop')} to clean up owned resources.`);
    const result = await health(service, path, headers);
    if (result.healthy) return;
    if (!service.process) throw new Error(`External Hindsight is not ready (${result.httpStatus ?? result.error}); start or repair that service first.`);
    await delay(250);
  }
}
// Freeze the same authority for Eve and the separate delivery worker. A change
// of recipient must never reuse an older build's grant. See notifications/DESTINATIONS.md.
function launchAuthority(config) {
  return { ...config.notifications, connections: config.connections, linq: config.linq };
}
function connectionStatus(settings, runtime) {
  const { connections, destinations, terminalUpdates } = connectionReview(settings, runtime);
  let listener;
  for (const line of connections)
    if (line.listenerMode === 'local') line.software = listener ??= linqSoftwareStatus();
  return { connections, destinations, terminalUpdates };
}

// A PID can be reused. Only this launch's receipt can establish readiness
// or closure. Both timestamps are UTC ISO strings. See scheduling/RUNTIME.md.
function schedulerLifecycle(scheduler) {
  if (!scheduler || !existsSync(scheduler.receipt)) return null;
  const record = readJson(scheduler.receipt);
  return record.pid === scheduler.process.pid && record.at >= scheduler.startedAt ? record : null;
}

// Startup progress is advisory only. A launcher never owns service cleanup.
// See docs/storage.md#timezone-independent-process-ownership.
function launcherActive(identity) {
  try { return Boolean(ownedProcess(identity)); }
  catch { return false; } // A reused PID or unverifiable launcher cannot prove progress.
}

export async function status(password, recorded = runtimeRecord()) {
  if (recorded?.state === 'starting') {
    const launcher = recorded.foreground ?? recorded.startingProcess;
    if (launcher?.startTimeZone === 'UTC') {
      if (launcherActive(launcher)) return { state: 'starting', home, startedAt: recorded.startedAt };
      // A manual start can publish readiness and exit between the read and ps.
      const published = runtimeRecord();
      if (published?.startedAt === recorded.startedAt && published.state === 'ready') recorded = published;
    }
  }
  const saved = existsSync(modelSettingsPath()) ? readJson(modelSettingsPath()) : null;
  const modelSettings = saved?.models?.main ? modelSettingsReport(modelsFromSettings(saved))
    : { state: 'not-configured', next: `Run ${command('setup')} to prepare shared model settings.` };
  const readiness = modelSettings.effective ? await modelReadiness(modelSettings) : undefined;
  const login = { ...loginStatus(home), selected: saved?.login };
  const stopped = () => ({ login, modelSettings, modelReadiness: readiness,
    ...connectionStatus({ ...saved, connections: selectedConnections(saved ?? {}) }),
    memoryReadiness: saved ? memoryReadiness(saved) : undefined });
  if (!recorded) return { state: 'stopped', home, ...stopped() };
  // A startup snapshot can outlive a pause or deletion. Only report live timing.
  const { dailyWakeUp: startupWakeUp, everReady, startingProcess, notifications, inputs, refresh, chatgptSelected, receiverCredentials: launched, ...receipt } = recorded;
  publicLinqStatus(receipt);
  if (receipt.state === 'stopped') return { ...receipt, ...stopped() };
  const eveRunning = receipt.eve?.process && ownedProcess(receipt.eve.process);
  const hindsightRunning = receipt.hindsight?.mode === 'external' || (receipt.hindsight?.process && ownedProcess(receipt.hindsight.process));
  const eve = eveRunning ? await health(receipt.eve, '/eve/v1/health') : { healthy: false };
  // Never send today's key to a previous installation's address.
  const resolved = saved && settings(saved).values;
  const requested = resolved?.hindsight;
  try { password ??= connectionPassword(); } catch { /* Report missing access below, never mint a replacement. */ }
  const paired = requested?.mode === receipt.hindsight.mode && requested.url === receipt.hindsight.url &&
    (!memoryKey(requested.url) || inputs && password && inputs.access === memoryAccess(requested, password, inputs.salt));
  const hindsight = !paired ? { healthy: false, error: 'Memory access changed. Check the saved connection before restarting.' }
    : hindsightRunning ? await health(receipt.hindsight, '/health/ready', memoryHeaders(receipt.hindsight)) : { healthy: false };
  const postgresRunning = receipt.postgres?.process ? Boolean(ownedProcess(receipt.postgres.process)) : null;
  const schedulerRunning = receipt.scheduler ? Boolean(ownedProcess(receipt.scheduler.process)) : null;
  const schedulerState = schedulerLifecycle(receipt.scheduler);
  // A first creation blocked on guidance has no identity for GET to match.
  let wakeUp = startupWakeUp?.code === 'missing_preferences' ? startupWakeUp : null;
  if (eve.healthy && startupWakeUp && !wakeUp) {
    if (!password) { wakeUp = { status: 'unverified', code: 'missing_credential', reason: 'Restore the private connection.json used to launch Jobber.' }; }
    else try {
      wakeUp = await dailyWakeUp(receipt.eve.url, 'GET', authorization(password));
      const expectedId = startupWakeUp.schedule?.scheduleId ?? startupWakeUp.removedScheduleId;
      if (!expectedId || (wakeUp.schedule?.scheduleId ?? wakeUp.removedScheduleId) !== expectedId || wakeUp.name !== startupWakeUp.name)
        wakeUp = { status: 'unverified', reason: 'The live heartbeat could not be matched to the startup identity.' };
    } catch (error) {
      wakeUp = error.httpStatus === 401 || error.httpStatus === 403
        ? { status: 'unverified', code: 'missing_credential', reason: 'Eve denied access. Restore the private connection.json used to launch Jobber.' }
        : { status: 'unverified', reason: error.message };
    }
  }
  const state = receipt.state === 'ready' && eve.healthy && hindsight.healthy && postgresRunning && schedulerRunning &&
    schedulerState?.state === 'ready' ? 'ready' : 'incomplete';
  const needsBindingStatus = notifications && linqUpdateConnections(notifications).some(item =>
    item.linq.pendingId || (item.id === 'linq' && notifications.linq && !receipt.linqStatus?.linq?.destinationRef));
  if (postgresRunning && receipt.linqStatus && needsBindingStatus) {
    try {
      const { uri } = databaseOperation(receipt.postgres.configuration, 'connection');
      await refreshLinqStatus(schedulerDatabaseUri(uri), notifications, receipt.linqStatus);
    } catch { receipt.linqStatusIssue = 'Could not refresh Linq destination status. Check storage.'; }
  }
  await telegramStatus(receipt, notifications, state === 'ready');
  // A failed Telegram receiver can lose its registration in the receipt.
  // Keep that failure, never substitute a newer saved phone or terminal grant.
  const launchedConnections = notifications?.connections ?? selectedConnections({ models: saved?.models, linq: notifications?.linq });
  const connections = launchedConnections.filter(item => item.channel !== 'mcp' && item.channel !== 'a2a');
  const activeIds = new Map(connections.map((item, index) => [item.id, index]));
  for (const item of resolved?.connections ?? []) {
    const index = activeIds.get(item.id);
    if (index === undefined) {
      if (!serviceConnection(item, resolved.linq)) connections.push(item);
    } else if (item.deferred) {
      // Overlay setup intent only on the same launched receiver.
      const { deferred, ...receiver } = item;
      if (isDeepStrictEqual(receiver, connections[index])) connections[index] = item;
    }
  }
  const active = connectionStatus({ notifications, linq: notifications?.linq, connections },
    { ...receipt, state, receiverCredentials: launched });
  return { ...receipt, login, modelSettings, modelReadiness: readiness, memoryReadiness: memoryReadiness(saved, receipt.hindsight), state, ...active,
    ...(wakeUp ? { dailyWakeUp: wakeUp } : {}),
    ...(receipt.scheduler ? { scheduler: { ...receipt.scheduler, running: schedulerRunning, lifecycle: schedulerState } } : {}),
    ...(receipt.postgres ? { postgres: { ...receipt.postgres, running: postgresRunning } } : {}),
    eve: { ...receipt.eve, running: Boolean(eveRunning), ...eve }, hindsight: { ...receipt.hindsight, running: Boolean(hindsightRunning), ...hindsight } };
}
function bindWorkflowData(appRoot, dataDirectory) {
  // Eve 1.27 explicitly supplies its app-local path to Workflow, overriding the SDK env.
  // The self-hosting contract supports mounting this native path on persistent storage.
  const nativePath = join(appRoot, '.eve', '.workflow-data');
  if (resolve(nativePath) === resolve(dataDirectory)) return;
  mkdirSync(dataDirectory, { recursive: true });
  mkdirSync(dirname(nativePath), { recursive: true });
  const existing = lstatSync(nativePath, { throwIfNoEntry: false });
  if (!existing) { symlinkSync(dataDirectory, nativePath, 'dir'); return; }
  if (existing.isSymbolicLink() && resolve(dirname(nativePath), readlinkSync(nativePath)) === resolve(dataDirectory)) return;
  throw new Error(`Native Workflow state already exists at ${nativePath}. Preserve and explicitly relocate or select that state before binding ${dataDirectory}; Jobber will not overwrite it.`);
}
export function buildState(appRoot) {
  const builtPath = join(appRoot, '.output', 'jobber-config.json');
  const config = buildSettings(readJson(builtPath));
  // Never combine an old route with live credentials from a different connection.
  const requested = settings().values;
  const requestedBuild = buildSettings(requested);
  if (!isDeepStrictEqual(launchAuthority(config), launchAuthority(requestedBuild)))
    throw new Error(`Connections or notification settings changed. Rebuild with ${command('build')} before starting Jobber.`);
  const routes = config.hindsight.mode === 'managed'
    ? ['mode', 'url', 'python', 'generationRoute'] : ['mode', 'url'];
  if (routes.some(key => config.hindsight[key] !== requested.hindsight[key])) {
    throw new Error(`Hindsight settings changed. Rebuild with ${command('build')} and restart before using the new connection.`);
  }
  const nativeBuiltPath = join(appRoot, '.output', 'jobber-native-models.json');
  const nativeBuilt = existsSync(nativeBuiltPath) ? readJson(nativeBuiltPath) : null;
  const path = join(appRoot, 'agent', 'agent.ts');
  const source = { path, sha256: createHash('sha256').update(readFileSync(path)).digest('hex') };
  const pendingBuild = JSON.stringify(config) !== JSON.stringify(requestedBuild) || source.sha256 !== nativeBuilt?.source.sha256;
  Object.assign(config.hindsight, { provider: requested.hindsight.provider, model: requested.hindsight.model, reasoning: requested.hindsight.reasoning });
  return { config, models: requested.models, nativeModels: { authority: modelSettingsPath() + ':models', definitionSource: source, built: nativeBuilt?.models ?? null, builtSource: nativeBuilt?.source ?? null,
    builtPolicy: nativeBuilt?.declaredPolicy ?? null, builtEvidence: nativeBuilt?.evidence ?? null },
    pendingBuild };
}
function reportStart(current, alreadyRunning) {
  if (current.state !== 'ready') throw new Error(`Jobber is not ready. Run ${command('status')} and inspect the service logs it lists.`);
  // The setup child returns this same final readiness check through a private
  // pipe. Avoid a second full status process and three HTTP reads.
  if (process.argv[3] === '--json') {
    console.log(JSON.stringify({ ...current, alreadyRunning }));
    return;
  }
  if (alreadyRunning) showModelReadiness(current.modelReadiness);
  const conversation = conversationNext(current) ?? 'Check your selected connections in status.';
  console.log(`
${alreadyRunning ? 'Jobber is already running.' : 'Jobber is ready.'}

${conversation}
Memory authorization and generation are unverified. ${current.memoryReadiness.next}
Diagnostics:    ${command('status')}`);
  for (const item of current.connections.filter(entry => entry.channel === 'linq' || entry.channel === 'telegram'))
    console.log(item.id + '  ' + item.conversation + '. Updates ' + item.delivery + '.' +
      (item.next === item.software?.next ? '' : ' ' + item.next));
  const repair = softwareAdvice(current);
  if (repair) console.warn(repair);
  for (const issue of current.linqCleanup ?? []) console.warn(issue.id + '  ' + issue.next);
  if (current.dailyWakeUp) {
    const wakeUp = current.dailyWakeUp;
    if (wakeUp.reason) console.warn(wakeUp.reason);
    const timing = wakeUp.schedule?.expression;
    console.log(`Wake-up: ${wakeUp.status}${timing ? `; ${timing.type === 'cron' ? timing.cron : timing.at} (${timing.timezone ?? 'UTC'})` : ''}${wakeUp.nextRun ? `; next ${wakeUp.nextRun}` : ''}`);
  }
}

function requestSetup(reason = 'Finish setup before starting Jobber.') {
  console.error(reason + '\n' + command('setup'));
  process.exitCode = 1;
}

// Check before recovery shutdown or manager access. The login service
// has its own environment and records its own failure. No account call.
// See docs/storage.md#review-and-resume-setup.
function startupInputsReady(appRoot, foreground) {
  const configured = existsSync(modelSettingsPath());
  const needsKey = configured && !process.env.AGENT_DATA_API_KEY?.trim();
  if (configured && !needsKey && existsSync(join(appRoot, '.output', 'jobber-config.json'))) return true;
  const reason = needsKey ? 'Set the agent-data search key before starting Jobber.' : undefined;
  if (foreground) throw new Error(reason ?? 'Finish setup before starting the login service.');
  requestSetup(reason);
  return false;
}

async function start(appRoot, previous, foreground) {
  verifyEvePatch(appRoot);
  if (previous && previous.state !== 'stopped') {
    if (previous.home !== home || resolve(previous.appRoot) !== resolve(appRoot))
      throw new Error('Use the recorded application and home for this installation.');
    const abandoned = previous.foreground && !ownedProcess(previous.foreground);
    if (previous.state !== 'starting' && !abandoned) {
      const existing = await status(undefined, previous);
      if (existing.state === 'ready') {
        if (foreground) throw new Error('Another Jobber is already running. Check status.');
        reportStart(existing, true);
        return;
      }
      const lost = previous.eve && !existing.eve.running || previous.scheduler && !existing.scheduler.running ||
        previous.postgres && !existing.postgres.running || previous.hindsight.process && !existing.hindsight.running;
      if (!lost || previous.foreground)
        throw new Error(`The recorded runtime is incomplete. Inspect ${command('status')} before restarting. No replacement services were started.`);
    } else if (previous.foreground && !abandoned) {
      throw new Error('The foreground service is already starting. Check status before retrying.');
    }
  }
  if (!startupInputsReady(appRoot, foreground)) return;
  if (previous && previous.state !== 'stopped') await stop(appRoot, { recovering: true });
  const { config, models, nativeModels, pendingBuild } = buildState(appRoot);
  showModelReadiness(await modelReadiness(modelSettingsReport(models)));
  const eveEnv = eveEnvironment(config.hindsight);
  const linqListeners = previous ? ownedListeners(previous.state === 'stopped' ? previous : readJson(receiptPath)).filter(pendingListener) : [];
  if (pendingBuild) console.error('Settings have pending changes. Starting the recorded build; rebuild and restart to apply requested settings.');
  const managedMemory = config.hindsight.mode === 'managed';
  const resolved = managedMemory ? checkManagedLaunch(config.hindsight) : undefined;
  const chatgpt = resolved?.chatgpt;
  const port = await availablePort(config.runtime.port, 'Eve');
  bindWorkflowData(appRoot, config.runtime.workflowData);
  const logs = join(home, 'logs'); mkdirSync(logs, { recursive: true });
  const receipt = { state: 'starting', everReady: previousLaunch(previous), home, appRoot, foreground,
    startingProcess: foreground ? undefined : processIdentity(process.pid), startedAt: new Date().toISOString(), workflowData: config.runtime.workflowData,
    memory: config.memory, notifications: launchAuthority(config), linqListeners, pendingBuild, nativeModels, nativeDiagnostics: { logs: join(appRoot, '.eve', 'logs'), traces: join(appRoot, '.eve', 'traces') }, hindsight: { mode: config.hindsight.mode, url: config.hindsight.url, configuration: config.hindsight, chatgpt } };
  if (managedMemory) {
    if (!existsSync(config.hindsight.python)) throw new Error(`Hindsight's existing Python environment is missing at ${config.hindsight.python}. Configure hindsight.python or select external mode; start does not install services.`);
    await availablePort(managedPort(new URL(config.hindsight.url)), 'Managed Hindsight');
  } else {
    stage('external');
    await waitReady(receipt.hindsight, '/health/ready', memoryHeaders(receipt.hindsight), 'Connecting to memory...');
  }
  const storage = storageSettings(config);
  const local = defaults().hindsight;
  // pg0 extracts PostgreSQL on first use. Never adopt existing software or
  // inventory it on ordinary starts. See docs/storage.md#uninstall-preview.
  const extracting = storage.pg0Home === local.pg0Home && storage.pg0Installation === local.pg0Installation &&
    !inspect(storage.pg0Installation);
  const password = createPassword();
  receipt.inputs = launchInputs(config, eveEnv, password, undefined, resolved);
  receipt.chatgptSelected = Object.values(models).some(model => model?.provider === 'chatgpt');
  const auth = authorization(password);
  stage('storage');
  console.error('Starting managed PostgreSQL...');
  let uri;
  const started = databaseOperation(storage, 'start', {
    beforeStart: () => saveReceipt(receipt),
    connection: value => { uri = value; },
  });
  receipt.postgres = { ...databaseProcess(started), instance: 'jobber', mode: 'managed',
    configuration: { pg0Home: storage.pg0Home, pg0Installation: storage.pg0Installation, nativeBinary: started.nativeBinary } };
  // Record actual storage ownership independently of memory mode, before consumers.
  saveReceipt(receipt);
  if (!uri) throw new Error('The managed PostgreSQL instance has no connection URI.');
  if (extracting) generatedFiles(home).record([storage.pg0Installation]);
  Object.assign(receipt.postgres, await prepareManagedDatabases(uri, managedMemory));
  const schedulerUri = schedulerDatabaseUri(uri);
  const scheduler = await prepareScheduler(schedulerUri);
  if (managedMemory) receipt.hindsight.database = { ...receipt.postgres, name: 'hindsight' };
  saveReceipt(receipt);
  if (managedMemory) {
    stage('memory');
    await startManagedMemory(appRoot, receipt, uri, { environment: hindsightEnvironment(config, resolved) });
  }
  stage('eve');
  const url = `http://127.0.0.1:${port}`;
  await startLinqConnections(appRoot, url, schedulerUri, receipt, eveEnv, saveReceipt);
  saveReceipt(receipt);
  const telegram = await telegramRuntime(receipt, eveEnv);
  const grace = Number(eveEnv.WORKFLOW_POSTGRES_SHUTDOWN_GRACE_MS);
  const terminateMs = Math.min(25_000 + (Number.isSafeInteger(grace) && grace > 0 ? grace : 0), 2 ** 31 - 1);
  const unknownGrace = eveEnv.WORKFLOW_POSTGRES_SHUTDOWN_GRACE_MS === undefined &&
    ['.env.development.local', '.env.local', '.env.development', '.env'].some(file => existsSync(join(appRoot, file)));
  receipt.eve = { url, terminateMs: unknownGrace ? undefined : terminateMs, ...await launch(process.execPath,
    [join(appRoot, 'node_modules/eve/bin/eve.js'), 'start', '--host', '127.0.0.1', '--port', String(port)],
    { ...eveEnv, JOBBER_HOME: home, JOBBER_SCHEDULER_DATABASE_URL: schedulerUri,
      JOBBER_NOTIFICATIONS_CONFIG: JSON.stringify(receipt.notifications),
      WORKFLOW_LOCAL_DATA_DIR: config.runtime.workflowData, JOBBER_CONNECTION_PASSWORD: password }, appRoot, join(logs, 'eve.log')) };
  saveReceipt(receipt);
  await waitReady(receipt.eve, '/eve/v1/health', {}, 'Starting Jobber...');
  const server = groupMembers(receipt.eve.process).filter(item => item.parent === receipt.eve.process.pid &&
    item.uid === process.getuid() && item.executable === receipt.eve.process.executable);
  if (server.length === 1) receipt.eve.server = server[0];
  saveReceipt(receipt);
  const admitted = await health(receipt.eve, '/eve/v1/info', { Authorization: auth });
  if (!admitted.healthy) throw new Error(`Eve is live but native authenticated info failed (${admitted.httpStatus}). Inspect ${receipt.eve.log}.`);
  stage('schedules');
  const schedulesReady = await health(receipt.eve, '/eve/v1/schedules/health', { Authorization: auth });
  if (!schedulesReady.healthy) throw new Error(`Schedule delivery route is not ready (${schedulesReady.httpStatus}). Inspect ${receipt.eve.log}.`);
  receipt.dailyWakeUp = await dailyWakeUp(receipt.eve.url, 'POST', auth);
  saveReceipt(receipt);
  const schedulerStartedAt = new Date().toISOString();
  const workerEnv = { ...schedulerEnvironment(receipt.notifications, eveEnv), ...telegram.senders, JOBBER_HOME: home,
    JOBBER_SCHEDULER_DATABASE_URL: schedulerUri, JOBBER_SCHEDULER_BASE_URL: receipt.eve.url,
    JOBBER_NOTIFICATIONS_CONFIG: JSON.stringify(receipt.notifications), JOBBER_CONNECTION_PASSWORD: password };
  receipt.scheduler = { ...scheduler, startedAt: schedulerStartedAt, ...await launch(process.execPath,
    [join(appRoot, 'scripts', 'scheduler-worker.mjs')], workerEnv, appRoot, join(logs, 'scheduler.log')) };
  receipt.receiverCredentials = receiverCredentials(receipt.notifications, eveEnv, workerEnv);
  receipt.scheduler.receipt = join(home, `scheduler-worker.${receipt.scheduler.process.pid}.json`);
  saveReceipt(receipt);
  const schedulerDeadline = performance.now() + 90_000;
  for (;;) {
    if (performance.now() >= schedulerDeadline) throw new Error('Scheduler readiness timed out. Check its log and stop the incomplete instance.');
    if (!stillStarting(receipt.scheduler)) throw new Error(`Scheduler exited before readiness. Inspect ${receipt.scheduler.log}.`);
    const current = schedulerLifecycle(receipt.scheduler);
    if (current?.state === 'ready') break;
    if (current?.state === 'failed') throw new Error(`Scheduler failed: ${current.error}`);
    await delay(250);
  }
  await telegram.start(launch, saveReceipt);
  delete receipt.startingProcess;
  receipt.state = 'ready';
  receipt.everReady = true;
  saveReceipt(receipt);
  if (foreground) return receipt;
  reportStart(await status(password, receipt), false);
}
// Children are reparented when the launcher exits. Preserve every other
// identity field. See docs/storage.md#surviving-workers.
function matchesWorker(current, saved) {
  return saved && isDeepStrictEqual({ ...current, parent: saved.parent }, saved);
}

function signal(target, name) {
  try { process.kill(target, name); }
  catch (error) { if (error.code !== 'ESRCH') throw error; }
}

async function stopGroup(service, timeout = 90_000) {
  if (!service?.process) return;
  const members = groupMembers(service.process);
  if (!members.length) return;
  const leader = members.find(item => item.pid === service.process.pid);
  const owned = leader ? leader.startedAt === service.process.startedAt :
    members.every(item => service.members?.some(saved => matchesWorker(item, saved)));
  if (!owned) throw new Error(`Cannot verify the surviving group for ${service.log}. Check status. No signal sent.`);
  signal(-service.process.group, 'SIGTERM');
  console.error(`Waiting for owned process group ${service.process.group} to stop. Diagnostics in ${service.log}`);
  const started = performance.now();
  while (groupMembers(service.process).length) {
    if (performance.now() - started >= timeout) throw new Error(`Service did not stop. Inspect ${service.log} and repeat ${command('stop')}.`);
    await delay(250);
  }
}

async function stopEve(receipt) {
  const { eve } = receipt;
  if (!eve || ownedProcess(eve.process)) return stopGroup(eve);
  const inspect = () => {
    checkPrivate(receiptPath);
    const current = readJson(receiptPath);
    if (current.home !== home || current.appRoot !== receipt.appRoot || current.startedAt !== receipt.startedAt ||
        !isDeepStrictEqual(current.eve, eve)) throw new Error('The runtime changed. Inspect status before retrying.');
    const members = groupMembers(eve.process);
    if (!members.length) return false;
    if (members.length !== 1 || !matchesWorker(members[0], eve.server) || eve.server.parent !== eve.process.pid ||
        eve.server.uid !== process.getuid() || !Number.isSafeInteger(eve.terminateMs) || eve.terminateMs < 25_000)
      throw new Error('Cannot verify a single orphan Eve server and its shutdown grace. Check status. No signal sent.');
    return true;
  };
  if (inspect()) {
    signal(eve.server.pid, 'SIGTERM');
    const started = performance.now();
    let forced = false;
    while (groupMembers(eve.process).length) {
      if (!forced && performance.now() - started >= eve.terminateMs && inspect()) {
        signal(eve.server.pid, 'SIGKILL');
        forced = true;
        eve.forcedStopAt = new Date().toISOString();
        saveReceipt(receipt);
        console.error('Stopped the verified orphan Eve server after its shutdown grace elapsed.');
      }
      if (performance.now() - started > eve.terminateMs + 5000)
        throw new Error('Eve server shutdown remains unverified. Check status before restarting.');
      await delay(250);
    }
  }
  await availablePort(Number(new URL(eve.url).port), 'Eve');
}

async function stop(appRoot, { recovering = false, receipt = runtimeRecord(), removing = false } = {}) {
  if (!receipt) { console.log('Jobber is stopped.'); return; }
  if (receipt.home !== home || resolve(receipt.appRoot) !== resolve(appRoot))
    throw new Error('This runtime belongs to another installation. Check the recorded home and application. No signal sent.');
  const retryCleanup = receipt.state === 'stopped';
  const pending = ownedListeners(receipt).filter(pendingListener);
  if (retryCleanup && !pending.length) {
    if (!removing) console.log('Jobber is stopped.');
    return;
  }
  delete receipt.startingProcess;
  const shutdownErrors = [];
  // A listener-only retry cannot establish anything about an earlier
  // scheduler or storage failure. Preserve that evidence for uninstall.
  receipt.shutdownErrors = retryCleanup ? (receipt.shutdownErrors ?? []).filter(
    error => !pending.some(item => error.stage === 'Linq shutdown ' + item.id)) : [];
  function recordError(stage, error) {
    if (removing) {
      const check = stage === 'scheduler connection verification' ? 'Scheduler connections' : stage;
      console.error('× ' + check + ' unverified');
    }
    shutdownErrors.push(error);
    receipt.shutdownErrors.push({ stage, name: error.name, message: error.message, code: error.code, stack: error.stack });
  }
  if (retryCleanup) {
    await stopLinqConnections(receipt, stopGroup, saveReceipt, recordError, removing);
    saveReceipt(receipt);
    if (shutdownErrors.length) throw shutdownErrors[0];
    if (!removing) console.log('Jobber is stopped. Linq cleanup verified.');
    return;
  }
  // Stop long polling before Eve or PostgreSQL. Preserve ownership on timeout.
  // Report verified exits separately from a scheduler receipt, database
  // check or remote listener result. See docs/storage.md#shutdown-and-return-checks.
  function stopped(name, service) {
    if (removing && service?.process) console.error('✓ ' + name + ' stopped');
  }
  for (const receiver of receipt.telegram ?? []) {
    await stopGroup(receiver, 10000);
    stopped('Telegram polling', receiver);
  }
  if (receipt.scheduler) {
    await stopGroup(receipt.scheduler);
    stopped('Scheduler', receipt.scheduler);
    const closed = schedulerLifecycle(receipt.scheduler);
    if (!recovering && closed?.state !== 'closed')
      recordError('scheduler shutdown', new Error(`Scheduler did not record successful native shutdown. Inspect ${receipt.scheduler.log} and ${receipt.scheduler.receipt}.`));
    receipt.scheduler.lifecycle = closed;
    saveReceipt(receipt);
  }
  let cleanupComplete = await stopLinqConnections(receipt, stopGroup, saveReceipt, recordError, removing);
  await stopEve(receipt);
  stopped('Eve', receipt.eve);
  if (receipt.scheduler && receipt.postgres?.running !== false) {
    // Verification is evidence, not a prerequisite for independent cleanup. An
    // unavailable database is not an observed zero; preserve all errors below.
    // Contracts and the native stopped-database reproduction: ../docs/storage.md.
    receipt.scheduler.connectionsRemaining = null;
    let client;
    try {
      const { Client } = await import('pg');
      const { uri } = databaseOperation(receipt.postgres.configuration, 'connection');
      client = new Client({ connectionString: schedulerDatabaseUri(uri), connectionTimeoutMillis: 5000, query_timeout: 5000, application_name: 'jobber-schedules-close-check' });
      await client.connect();
      const deadline = performance.now() + 90_000;
      for (;;) {
        if (performance.now() >= deadline) throw new Error('Checking scheduler connections timed out. Inspect the PostgreSQL log.');
        const { rows: [{ remaining }] } = await client.query(`SELECT count(*)::integer AS remaining FROM pg_stat_activity
          WHERE datname=current_database() AND application_name IN ('jobber-schedules-http','jobber-schedules-worker')`);
        if (remaining === 0) { receipt.scheduler.connectionsRemaining = remaining; break; }
        await delay(250);
      }
    } catch (error) { recordError('scheduler connection verification', error); }
    finally {
      if (client) {
        try { await client.end(); }
        catch (error) { recordError('scheduler verification client closure', error); }
      }
    }
  }
  let memoryClosed = true;
  try {
    await stopManagedMemory(receipt);
    stopped('Managed Hindsight', receipt.hindsight);
  } catch (error) { memoryClosed = cleanupComplete = false; recordError('memory shutdown', error); }
  if (memoryClosed) try {
    const recorded = receipt.postgres ?? receipt.hindsight.database;
    if (recorded || !removing && receipt.hindsight.mode === 'managed') {
      // Older receipts stored storage under memory; use them without rewriting history.
      const storage = recorded?.configuration ?? { ...storageSettings({ hindsight: receipt.hindsight.configuration }),
        ...(recorded?.nativeBinary ? { nativeBinary: recorded.nativeBinary } : {}) };
      const database = databaseProcess(databaseOperation(storage, 'info'));
      if (!database.running && recorded?.process && ownedProcess(recorded.process))
        throw new Error('The recorded PostgreSQL process is still running. Restore healthy storage before stopping it.');
      if (database.running) {
        if (!recorded?.process) throw new Error(`Owned consumers exited but pg0 remains running at ${database.dataDirectory}. Its start was not fully recorded; inspect the runtime receipt before stopping this instance manually.`);
        if (database.process.pid !== recorded.process.pid || !ownedProcess(recorded.process)) throw new Error('The named database has changed process ownership; no stop was sent.');
        const stopped = databaseOperation(storage, 'stop');
        if (stopped.running) throw new Error('PostgreSQL still reports running. Check status before retrying.');
        const deadline = performance.now() + 90_000;
        while (ownedProcess(database.process)) {
          if (performance.now() >= deadline) throw new Error('PostgreSQL did not stop. Check the data directory and repeat stop.');
          await delay(250);
        }
        if (postmaster(database.dataDirectory)) throw new Error('PostgreSQL restarted during shutdown. Check the owner before retrying.');
      }
    }
    stopped('PostgreSQL', recorded);
    if (receipt.postgres) receipt.postgres.running = false;
    if (receipt.hindsight.database) receipt.hindsight.database.running = false;
  } catch (error) { cleanupComplete = false; recordError('PostgreSQL shutdown', error); }
  receipt.state = cleanupComplete ? 'stopped' : 'incomplete';
  if (cleanupComplete) receipt.stoppedAt = new Date().toISOString();
  try { saveReceipt(receipt); }
  catch (error) { recordError('shutdown receipt', error); }
  if (shutdownErrors.length === 1) throw shutdownErrors[0];
  if (shutdownErrors.length > 1) throw new AggregateError(shutdownErrors, 'Jobber shutdown reported multiple failures. Inspect the retained shutdownErrors and service logs.');
  if (!recovering && !removing) console.log('Jobber stopped. Saved state is preserved.');
}
export function lockRuntime() {
  // A still-running previous version may own the old operation receipt.
  const previous = readOwnership(lockPath);
  if (previous && ownedProcess(previous.process)) throw new Error('Another Jobber operation is running. Wait for it to finish.');
  return acquireLock(home, 'runtime.lock', 'Another Jobber operation is running. Wait for it to finish.');
}

// A ready model catalog belongs to the checkout. Another private home
// can still need a build. Check the supervisor's actual inputs before
// recommending a restart, without launching anything or acquiring its lock.
function returnAdvice(current, appRoot, operation) {
  if (current.state === 'starting')
    return 'Jobber is starting. Wait for startup to finish, then check\n' + command('status');
  if (current.memoryIssue && current.eve?.healthy && current.postgres?.running && current.scheduler?.running &&
      current.scheduler.lifecycle?.state === 'ready')
    return operation === 'status' ? current.memoryIssue : undefined;
  if (current.state === 'incomplete')
    return operation === 'status'
      ? 'Inspect the listed logs before stopping the remaining services.\n' + command('stop')
      : 'Some services may still be running. Inspect their status before restarting.\n' + command('status');
  if (current.state === 'ready') return;
  if (current.modelReadiness?.build.inspection !== 'ready' || current.modelReadiness.main.status === 'blocked')
    return 'Finish setup before opening a conversation.\n' + command('setup');
  try {
    if (buildState(appRoot).pendingBuild)
      return 'The build does not match your saved settings. Reopen setup.\n' + command('setup');
  } catch {
    // A broken private file can include sensitive input in a parser error.
    return 'Cannot verify this build against the current settings. Reopen setup.\n' + command('setup');
  }
  return 'Jobber is stopped. Starting can resume scheduled work and incur charges.\n' + command('start');
}

// A login service can outlive many edits. Re-read the committed file with
// its original shell in a short-lived process. The private pipe is never a
// command argument, public status field, log or persistent credential copy.
function replacement(record) {
  if (!record || record.state !== 'ready' || record.hindsight.mode !== 'managed')
    throw new Error('Check the running managed memory service and retry setup.');
  const { values } = settings();
  const resolved = checkManagedLaunch(values.hindsight);
  const plan = activation(record, values, modelSettingsReport(values.models).effective, {}, resolved);
  if (plan.nextAction === 'save') return;
  if (plan.nextAction !== 'restart-hindsight')
    throw new Error('The running Jobber connection changed. Review the saved settings before restarting.');
  return { startedAt: record.startedAt, generation: plan[activationTarget].inputs.generation,
    configuration: values.hindsight, environment: hindsightEnvironment(values, resolved), chatgpt: resolved.chatgpt };
}
function committedReplacement() {
  const child = spawnSync(process.execPath, [join(import.meta.dirname, 'runtime.mjs'), 'memory-inputs'],
    { env: launchShell, stdio: ['ignore', 'ignore', 'ignore', 'pipe'], encoding: 'utf8' });
  if (child.status !== 0) throw new Error('Could not verify the saved memory settings. Reopen setup.');
  return JSON.parse(child.output[3]);
}

async function refreshMemory(appRoot, record, target, requested, beforeStop) {
  if (!requested || record.startedAt !== target.startedAt || record.startedAt !== requested.startedAt ||
      target.generation !== requested.generation)
    throw new Error('Jobber restarted while preparing memory. Check status.');
  const { uri } = databaseOperation(record.postgres.configuration, 'connection');
  record.memoryIssue = 'Memory is restarting. If it remains unavailable, reopen setup to retry Hindsight.';
  saveReceipt(record);
  try {
    beforeStop?.();
    await stopManagedMemory(record);
    await availablePort(managedPort(new URL(record.hindsight.url)), 'Managed Hindsight');
    Object.assign(record.hindsight, { configuration: requested.configuration, chatgpt: requested.chatgpt });
    delete record.hindsight.members;
    await startManagedMemory(appRoot, record, uri, requested);
    return record;
  } catch (error) {
    record.memoryIssue = 'Saved memory settings are inactive. Check the Hindsight log, then reopen setup to retry Hindsight.';
    saveReceipt(record);
    throw error;
  }
}

async function waitForService(test, action, timeout) {
  const deadline = performance.now() + timeout;
  while (performance.now() < deadline) {
    const result = test();
    if (result) return result;
    await delay(300);
  }
  throw new Error(`Login service ${action} was not confirmed. Check ${command('status')} and the private service log.`);
}

async function startupFailure(appRoot, foreground, error) {
  // An ordinary startup failure is owner-actionable. Leave an outcome
  // even when it happened before pg0 created the first ownership record.
  let owner = runtimeRecord();
  if (owner && owner.state !== 'stopped') {
    if (!isDeepStrictEqual(owner.foreground, foreground)) throw error;
    try { await stop(appRoot, { recovering: true }); }
    catch { /* The receipt retains shutdown evidence and any surviving owners. */ }
    owner = runtimeRecord();
  }
  const result = owner ?? { state: 'stopped', everReady: false, home, appRoot, hindsight: {} };
  if (result.state === 'stopped') {
    result.foreground = foreground;
    result.startedAt = new Date().toISOString();
  }
  const source = /agent-data/.test(error.message) ? 'the agent-data search key' :
    /pg0|postgres|database/i.test(error.message) ? 'PostgreSQL storage' :
    /memory|hindsight/i.test(error.message) ? 'the Hindsight service and its settings' :
    /linq/i.test(error.message) ? 'Linq registration and the listener log' : 'the saved setup, build and service logs';
  result.startupIssue = 'The login service could not start Jobber. Check ' + source + ' and reopen setup.';
  saveReceipt(result);
  console.error(result.startupIssue);
}

// OS managers own restart and throttling. No background timer polls the
// service. Child exits or explicit manager signals end this foreground run.
export async function serve(appRoot) {
  const foreground = processIdentity(process.pid);
  const finished = Promise.withResolvers();
  let ending = false;
  let refreshing;
  const finish = failed => {
    if (ending) return;
    ending = true;
    finished.resolve(failed);
  };
  let worker;
  function watch(service) {
    const child = children.get(service?.process);
    if (!child) return;
    child.ref();
    const exited = () => finish(true);
    child.once('exit', exited);
    if (!stillStarting(service)) finish(true);
    return () => { child.off('exit', exited); child.unref(); };
  }
  async function reload() {
    const release = lockRuntime();
    try {
      const record = runtimeRecord();
      if (record?.foreground?.pid !== process.pid || record.state !== 'ready') return;
      const target = record.refresh;
      if (target?.state !== 'requested' || !ownedProcess(target.requester)) return;
      try {
        const requested = committedReplacement();
        if (ending || !ownedProcess(target.requester)) throw new Error('The approved request ended.');
        await refreshMemory(appRoot, record, target, requested, () => { worker?.(); worker = undefined; });
        worker = watch(record.hindsight);
      } catch (error) {
        record.refresh = { id: target.id, state: 'failed' };
        saveReceipt(record);
        throw error;
      }
    } finally { release(); }
  }
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => finish(false));
  let ready = false;
  process.on('SIGHUP', () => {
    if (!ready || ending || refreshing) return;
    refreshing = reload().catch(() => console.error('Memory refresh failed. Check status and reopen setup.'))
      .finally(() => { refreshing = undefined; });
  });
  const ownershipIssue = () => console.error('Cannot verify Jobber ownership. Inspect runtime.json and runtime-operation.json privately, then check status before retrying.');
  let release, previous;
  try {
    release = lockRuntime();
    previous = runtimeRecord();
  } catch {
    release?.();
    return ownershipIssue();
  }
  try {
    const receipt = await start(appRoot, previous, foreground);
    if (!receipt) return;
    watch(receipt.eve);
    watch(receipt.scheduler);
    worker = watch(receipt.hindsight);
    ready = true;
  } catch (error) {
    await startupFailure(appRoot, foreground, error).catch(ownershipIssue);
    return;
  } finally { release(); }
  const failed = await finished.promise;
  await refreshing;
  const close = lockRuntime();
  try {
    if (runtimeRecord()?.foreground?.pid === process.pid) await stop(appRoot, { recovering: failed });
  } finally { close(); }
  if (failed) process.exitCode = 1;
}

// Before registering, verify this is a prepared installation. The manager
// still has to prove actual launch and health under its own environment.
async function registrationReady(appRoot) {
  verifyEvePatch(appRoot);
  const { pendingBuild, config } = buildState(appRoot);
  if (pendingBuild) throw new Error('Build the reviewed settings before enabling startup at login.');
  const { servicePlan } = await import('./setup-services.mjs');
  const plan = servicePlan(config.hindsight);
  if (plan.issue || plan.install.length || config.hindsight.mode === 'managed' && !config.hindsight.model)
    throw new Error('Finish preparing storage and memory before enabling startup at login.');
}

// The foreground needs runtime.lock to perform its own shutdown. Wait for
// that process before taking the lock for survivor cleanup.
async function stopForeground(current, manager) {
  const owner = current?.foreground && current.state !== 'stopped' && ownedProcess(current.foreground);
  manager.stop(owner?.pid);
  if (owner) return waitForService(() => !ownedProcess(current.foreground), 'shutdown', 610_000);
}

// A start can be interrupted after pg0 launches but before its ownership
// record is published. Even external memory uses local scheduler storage.
export class ShutdownIssue extends Error {}

function verifyUnrecordedStorage(configuration) {
  const storage = storageSettings({ hindsight: configuration });
  const info = databaseOperation(storage, 'info');
  if (info.running || postmaster(info.dataDirectory || join(storage.pg0Home, 'instances/jobber/data')))
    throw new ShutdownIssue('A PostgreSQL process has no verified Jobber owner. Inspect the pg0 instance before retrying. No database stop was sent.');
}

// A detached worker may outlive its supervisor. For the same launch,
// report only verified group exits, separately from storage checks.
function verifyStoppedServices(receipt, report) {
  const groups = [['Scheduler', receipt.scheduler], ['Eve', receipt.eve], ['Managed Hindsight', receipt.hindsight],
    ...(receipt.telegram ?? []).map(item => ['Telegram polling', item]),
    ...ownedListeners(receipt).map(item => ['Linq listener', item])];
  let surviving = false;
  for (const [name, service] of groups) {
    if (!service?.process) continue;
    const present = groupMembers(service.process).length > 0;
    if (report) console.error(present ? '× ' + name + ' shutdown unverified' : '✓ ' + name + ' stopped');
    if (present) surviving = true;
  }
  if (report && receipt.scheduler && receipt.scheduler.connectionsRemaining !== 0)
    console.error('× Scheduler connections unverified');
  const database = receipt.postgres ?? receipt.hindsight?.database;
  if (postmaster(database?.dataDirectory))
    throw new ShutdownIssue('PostgreSQL is still present. Check the data directory and process owner.');
  if (report && database?.process)
    console.error(database.dataDirectory && database.running === false ? '✓ PostgreSQL stopped' : '× PostgreSQL shutdown unverified');
  if (surviving) throw new Error('A recorded service group is still present.');
}

// Uninstall holds activation.lock through file removal. Leave the runtime
// reservation with the caller until the matching registration is retired.
export async function stopForRemoval({ app, runtime, login }) {
  const managed = runtime?.foreground && runtime.state !== 'stopped';
  if (!login.supported && (managed || readSettingsFile().login))
    throw new ShutdownIssue('Cannot verify startup at login. Jobber may restart at login. Return to the original user session and check the login service.');
  const foreground = login.supported && (login.installed || managed)
    ? await stopForeground(runtime, login) : undefined;
  const release = lockRuntime();
  try {
    const receipt = runtimeRecord();
    if (receipt?.startedAt !== runtime?.startedAt || Boolean(receipt) !== Boolean(runtime))
      throw new Error('Jobber changed while stopping.');
    if (!receipt && existsSync(credentialPath))
      throw new ShutdownIssue('Restore the matching runtime record before removing Jobber.');
    // The same missing ownership boundary applies to a foreground exit
    // and to an earlier stopped record. Never start or stop a guessed instance.
    if (receipt?.hindsight?.configuration && !receipt.postgres && !receipt.hindsight.database)
      verifyUnrecordedStorage(receipt.hindsight.configuration);
    // A foreground stop already attempted remote cleanup. A new attempt
    // requires a new approval, even when the local processes have exited.
    if (receipt && !foreground) {
      try { await stop(app, { receipt, removing: true }); }
      catch (error) {
        if (receipt.state !== 'stopped' || !receipt.shutdownErrors?.length) throw error;
      }
    }
    if (receipt) {
      // The supervisor's progress went to its own log. Check for survivors
      // before rejecting an incomplete receipt so the owner sees what stopped.
      if (foreground) verifyStoppedServices(receipt, true);
      const { scheduler, postgres, shutdownErrors = [] } = receipt;
      const pending = ownedListeners(receipt).filter(pendingListener);
      if (receipt.state === 'stopped' && scheduler && (scheduler.lifecycle?.state !== 'closed' ||
          scheduler.lifecycle.pid !== scheduler.process.pid || !(scheduler.lifecycle.at >= scheduler.startedAt) ||
          scheduler.connectionsRemaining !== 0 || shutdownErrors.some(error => error.stage.startsWith('scheduler '))))
        throw new ShutdownIssue('Scheduler shutdown or zero connections could not be verified. Check the private scheduler and database logs.\n' +
          'After fixing the cause, a new approved start and clean stop can establish closure. Starting can resume paid work and deliveries.');
      if (receipt.state !== 'stopped' || postgres && postgres.running !== false ||
          shutdownErrors.some(error => !pending.some(item => item.cleanupPending && error.stage === 'Linq shutdown ' + item.id)))
        throw new Error('Shutdown remains unverified.');
      if (runtime.state === 'stopped') verifyStoppedServices(receipt, false);
    }
    const remotePending = receipt ? !await confirmLinqRemoval(receipt, saveReceipt, foreground ? runtime : undefined) : false;
    return { release, remotePending };
  } catch (error) { release(); throw error; }
}

async function managedOperation(operation, appRoot, current, manager) {
  if (operation === 'start') {
    if (!manager.installed || !manager.loaded) await registrationReady(appRoot);
    stage('login');
    manager.start();
    const checkAfter = performance.now() + 5_000;
    let checkedOwner = false;
    const started = await waitForService(() => {
      const record = runtimeRecord();
      if (!record?.foreground || record.startedAt === current?.startedAt) {
        // A rejected installation cannot safely write a startup receipt.
        // Inspect the manager once if startup never reached that boundary.
        if (!checkedOwner && performance.now() >= checkAfter) {
          checkedOwner = true;
          const owner = manager.inspect();
          if (!owner.active && !owner.pending)
            throw new Error('Login service exited before startup. Check the drive, selected installation and private settings.');
        }
        return false;
      }
      // Process presence identifies the current stage only, never health.
      if (record.state === 'starting') {
        if (record.scheduler) stage('schedules');
        else if (record.eve) stage('eve');
        else if (record.hindsight?.process) stage('memory');
        else stage('storage');
      }
      if (record.startupIssue) throw new Error('Login service launched. ' + record.startupIssue);
      if (record.state === 'stopped') throw new Error('Login service launched but Jobber stopped. Check status.');
      return record.state === 'ready' && ownedProcess(record.foreground) && record;
    }, 'startup', 450_000);
    if (!manager.matches(started.foreground.pid)) throw new Error('Cannot verify the user service. Check status.');
    reportStart(await status(undefined, started), false);
    return;
  }
  if (operation === 'stop') {
    const waited = await stopForeground(current, manager);
    const release = lockRuntime();
    try {
      // A read before observing exit can miss the final shutdown errors.
      const receipt = waited ? runtimeRecord() : undefined;
      if (waited && (!receipt || receipt.startedAt !== current.startedAt || receipt.shutdownErrors?.length))
        throw new Error('Cannot verify shutdown. Inspect the private service logs before replacing credentials.');
      await stop(appRoot, { recovering: !waited, receipt });
    } finally { release(); }
    return;
  }
  const replaced = await requestRefresh(current, JSON.parse(readFileSync(0, 'utf8')), pid => manager.refresh(pid));
  console.log(JSON.stringify(await status(undefined, replaced)));
}

// HUP carries no payload. Bind a live caller's approval to one launch in
// the existing private receipt. Nothing is replayed during startup.
export async function requestRefresh(current, target, signalOwner) {
  const id = randomUUID();
  const release = lockRuntime();
  try {
    const record = runtimeRecord();
    if (record?.state !== 'ready' || record.startedAt !== target.startedAt ||
        !isDeepStrictEqual(record.foreground, current.foreground) || !ownedProcess(record.foreground))
      throw new Error('The login service changed. Check status before retrying.');
    record.refresh = { id, state: 'requested', requester: processIdentity(process.pid),
      startedAt: target.startedAt, generation: target.generation };
    saveReceipt(record);
  } finally { release(); }
  try {
    signalOwner(current.foreground.pid);
    return await waitForService(() => {
      const record = runtimeRecord();
      if (record?.startedAt !== current.startedAt || record.state !== 'ready' || record.refresh?.id !== id)
        throw new Error('The login service changed. Check status before retrying.');
      if (record.refresh.state === 'failed') throw new Error('The service could not activate the approved memory settings.');
      if (record.refresh.state !== 'ready') return false;
      if (record.memoryIssue || record.inputs.generation !== target.generation ||
          isDeepStrictEqual(record.hindsight.process, current.hindsight.process) ||
          !ownedProcess(record.foreground) || !ownedProcess(record.hindsight.process))
        throw new Error('Cannot verify the replacement memory service. Check status.');
      return record;
    }, 'memory refresh', 400_000);
  } catch (error) {
    // A dead caller is never accepted, even if shutdown owns this lock.
    let close;
    try {
      close = lockRuntime();
      const record = runtimeRecord();
      if (record?.refresh?.id === id && record.refresh.state === 'requested') {
        delete record.refresh;
        saveReceipt(record);
      }
    } finally { close?.(); }
    throw error;
  }
}

export async function operate(operation, appRoot) {
  if (operation === 'status') {
    const current = await status();
    console.log(JSON.stringify({ ...current, next: returnAdvice(current, appRoot, operation) }, null, 2));
    return;
  }
  if (['connect', 'usage', 'remote-info'].includes(operation)) {
    const { terminalOptions, operateTerminal } = await import('./terminal.mjs');
    const options = terminalOptions(operation, process.argv.slice(3));
    if (!options) return;
    const current = await status();
    const next = returnAdvice(current, appRoot, operation);
    if (next) {
      console.error(next);
      process.exitCode = 1;
      return;
    }
    await operateTerminal(operation, options, current.eve.url, authorization(), current.modelSettings.effective.main);
    return;
  }
  if (!['start', 'stop', 'refresh-memory'].includes(operation)) throw new Error('Unsupported operation. Check the installed Jobber version.');
  if (!existsSync(home)) {
    if (operation === 'start') return requestSetup();
    if (operation === 'stop') { console.log('Jobber is stopped.'); return; }
  }
  const current = runtimeRecord();
  const managed = current?.state !== 'stopped' && current?.foreground;
  const saved = !managed && readSettingsFile();
  if (operation === 'start' && saved.checklistPending)
    return requestSetup('Finish the connection checklist before starting Jobber.');
  const startAtLogin = saved.login;
  const register = operation === 'start' && (managed ? !ownedProcess(managed) :
    (!current || current.state === 'stopped') && startAtLogin);
  if (register && !startupInputsReady(appRoot)) return;
  if (register || managed && operation !== 'start' || startAtLogin && operation === 'stop') {
    const manager = loginManager(home);
    if (!manager.supported) throw new Error('Login service unavailable. ' + manager.reason + ' Reopen setup to choose manual startup.');
    return managedOperation(operation, appRoot, current, manager);
  }
  const release = lockRuntime();
  try {
    if (operation === 'start') await start(appRoot, runtimeRecord());
    else if (operation === 'refresh-memory') {
      const record = runtimeRecord();
      const target = JSON.parse(readFileSync(0, 'utf8'));
      const result = await refreshMemory(appRoot, record, target, replacement(record));
      console.log(JSON.stringify(await status(undefined, result)));
    }
    else await stop(appRoot);
  }
  finally { release(); }
}

// Setup holds the public command reservation across stop, save and start.
// Each child still takes the service lock and loads the saved file afresh.
if (process.argv[1] === join(import.meta.dirname, 'runtime.mjs')) {
  if (process.argv[2] === 'memory-inputs') writeFileSync(3, JSON.stringify(replacement(runtimeRecord()) ?? null));
  else await operate(process.argv[2], resolve(import.meta.dirname, '..'));
}

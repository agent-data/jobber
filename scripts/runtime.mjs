import { telegramRuntime, telegramStatus } from './telegram-runtime.mjs';
import { isDeepStrictEqual } from 'node:util';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, readlinkSync, renameSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { checkManagedLaunch, generationEnvironment } from './managed-memory.mjs';
import { eveEnvironment, home, settings } from './settings.mjs';
import { buildSettings, modelSettingsPath, modelSettingsReport, readModelSettings } from '../models/settings.mjs';
import { databaseOperation, storageSettings } from './postgres.mjs';
import { processIdentity, ownedProcess as inspectOwnedProcess } from './process-identity.mjs';
import { schedulerEnvironment, uvExecutable } from './service-environment.mjs';
import { connectionReview, selectedConnections } from './connections.mjs';
import { managedEnrollment } from './linq-setup.mjs';
import { bindLinqSetup } from './linq-enrollment.mjs';
import { listenerStatus, listenerStopFailed, startLinqListener, verifyListenerRemoval } from './linq-listener.mjs';
import { prepareScheduler, schedulerDatabaseUri } from '../scheduling/runtime.mjs';

const receiptPath = join(home, 'runtime.json');
const credentialPath = join(home, 'connection.json');
const lockPath = join(home, 'runtime-operation.json');
const readJson = path => JSON.parse(readFileSync(path, 'utf8'));
function saveReceipt(receipt) {
  const temporary = `${receiptPath}.${process.pid}`;
  writeFileSync(temporary, JSON.stringify(receipt, null, 2) + '\n', { mode: 0o600 });
  renameSync(temporary, receiptPath);
}
const ownedProcess = identity => inspectOwnedProcess(identity, receiptPath);
function credentials() {
  if (!existsSync(credentialPath)) writeFileSync(credentialPath, JSON.stringify({ password: randomBytes(32).toString('base64url') }) + '\n', { flag: 'wx', mode: 0o600 });
  const result = readJson(credentialPath);
  if (typeof result.password !== 'string' || !result.password.trim()) throw new Error(`The local connection credential at ${credentialPath} is missing or invalid.`);
  return result;
}
function authorization() { return `Basic ${Buffer.from(`jobber-local:${credentials().password}`).toString('base64')}`; }
async function dailyWakeUp(url, method) {
  const endpoint = new URL('/eve/v1/schedules/daily-wake-up', url);
  const response = await fetch(endpoint, { method, redirect: 'error', headers: { Authorization: authorization() } });
  if (!response.ok) throw new Error(`Wake-up ${method === 'POST' ? 'initialization' : 'read'} failed: HTTP ${response.status}. Inspect the Eve log.`);
  const result = await response.json();
  if (result.outcome !== 'completed') throw new Error(`Wake-up operation ${result.outcome}: ${JSON.stringify(result.error ?? result.reason)}. Inspect the Eve log.`);
  const { ownerScope, ...view } = result.output;
  return view;
}
async function health(url, headers) {
  try {
    const response = await fetch(url, { headers });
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
function hindsightEnvironment(config) {
  const h = config.hindsight;
  return { ...generationEnvironment(h),
    HINDSIGHT_API_EMBEDDINGS_PROVIDER: h.embeddingsProvider, HINDSIGHT_API_EMBEDDINGS_LOCAL_MODEL: h.embeddingsModel,
    HINDSIGHT_API_EMBEDDINGS_LOCAL_FORCE_CPU: String(h.embeddingsForceCpu),
    HINDSIGHT_API_RERANKER_PROVIDER: h.rerankerProvider, HINDSIGHT_API_RERANKER_LOCAL_MODEL: h.rerankerModel,
    HINDSIGHT_API_RERANKER_LOCAL_FORCE_CPU: String(h.rerankerForceCpu),
    HINDSIGHT_API_KB_EMBEDDINGS_PROVIDER: h.knowledgeEmbeddingsProvider,
    PG0_HOME: h.pg0Home, PG0_INSTALLATION_DIR: h.pg0Installation, HF_HOME: h.cache };
}
const pythonArgs = config => ['run', '--offline', '--no-project', '--python', config.hindsight.python, '--', 'python'];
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
export async function startManagedMemory(appRoot, receipt, databaseUri) {
  const config = { hindsight: receipt.hindsight.configuration };
  const endpoint = new URL(receipt.hindsight.url);
  const env = { ...hindsightEnvironment(config), HINDSIGHT_API_DATABASE_URL: databaseUri };
  Object.assign(receipt.hindsight, await launch(uvExecutable(), [...pythonArgs(config), join(appRoot, 'scripts', 'hindsight.py'), '--host', '127.0.0.1', '--port', endpoint.port], env, home, join(home, 'logs', 'hindsight.log')));
  saveReceipt(receipt);
  await waitReady(receipt.hindsight, '/health/ready', process.env.HINDSIGHT_API_KEY ? { Authorization: `Bearer ${process.env.HINDSIGHT_API_KEY}` } : {}, 'Starting memory...');
  saveReceipt(receipt);
}
export async function stopManagedMemory(receipt) { await stopGroup(receipt.hindsight); }
function databaseProcess(info) {
  if (!info.running) return { ...info, process: null };
  const pid = Number(readFileSync(join(info.dataDirectory, 'postmaster.pid'), 'utf8').split('\n')[0]);
  const identity = processIdentity(pid);
  if (!identity) throw new Error('The named pg0 instance reports running but its PostgreSQL process is absent.');
  return { ...info, process: identity };
}
async function launch(file, args, env, cwd, log) {
  const fd = openSync(log, 'a', 0o600);
  const child = spawn(file, args, { cwd, env, detached: true, stdio: ['ignore', fd, fd] });
  closeSync(fd);
  await new Promise((resolve, reject) => { child.once('error', reject); child.once('spawn', resolve); });
  child.unref();
  const identity = processIdentity(child.pid);
  if (!identity) throw new Error(`Service exited immediately. Inspect ${log}.`);
  return { process: identity, launcher: file, log };
}
async function waitReady(service, path, headers, message) {
  console.error(message);
  for (;;) {
    if (service.process && !ownedProcess(service.process)) throw new Error(`Service exited before readiness. Inspect ${service.log}. Run npm run stop to clean up owned resources.`);
    const result = await health(`${service.url}${path}`, headers);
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
  const { connections, destinations } = connectionReview(settings, runtime);
  return { connections, destinations };
}

export async function status() {
  const saved = existsSync(modelSettingsPath()) ? readJson(modelSettingsPath()) : null;
  const modelSettings = saved?.models?.main ? modelSettingsReport(readModelSettings())
    : { state: 'not-configured', next: 'Run npm run setup to prepare shared model settings.' };
  const requested = connectionStatus({ ...saved, connections: selectedConnections(saved ?? {}) });
  if (!existsSync(receiptPath)) return { state: 'stopped', home, modelSettings, ...requested };
  // A startup snapshot can outlive a pause or deletion. Only report live timing.
  const { dailyWakeUp: startupWakeUp, notifications, ...receipt } = readJson(receiptPath);
  if (receipt.state === 'stopped') return { ...receipt, modelSettings, ...requested };
  if (receipt.listener) {
    try { receipt.listener = listenerStatus(receipt.listener); }
    catch {
      receipt.listener.ready = false;
      receipt.listenerIssue = 'Listener status unavailable. Check its private receipt before restarting.';
    }
    if (receipt.listenerIssue) receipt.listener.ready = false;
  }
  const eveRunning = receipt.eve?.process && ownedProcess(receipt.eve.process);
  const hindsightRunning = receipt.hindsight?.mode === 'external' || (receipt.hindsight?.process && ownedProcess(receipt.hindsight.process));
  const eve = eveRunning ? await health(`${receipt.eve.url}/eve/v1/health`) : { healthy: false };
  const hindsight = hindsightRunning ? await health(`${receipt.hindsight.url}/health/ready`, process.env.HINDSIGHT_API_KEY ? { Authorization: `Bearer ${process.env.HINDSIGHT_API_KEY}` } : {}) : { healthy: false };
  const postgresRunning = receipt.postgres?.process ? Boolean(ownedProcess(receipt.postgres.process)) : null;
  const schedulerRunning = receipt.scheduler ? Boolean(ownedProcess(receipt.scheduler.process)) : null;
  const schedulerState = receipt.scheduler && existsSync(receipt.scheduler.receipt) ? readJson(receipt.scheduler.receipt) : null;
  let wakeUp = null;
  if (eve.healthy && startupWakeUp) {
    try {
      wakeUp = await dailyWakeUp(receipt.eve.url, 'GET');
      const expectedId = startupWakeUp.schedule?.scheduleId ?? startupWakeUp.removedScheduleId;
      if (!expectedId || (wakeUp.schedule?.scheduleId ?? wakeUp.removedScheduleId) !== expectedId || wakeUp.name !== startupWakeUp.name)
        wakeUp = { status: 'unverified', reason: 'The live heartbeat could not be matched to the startup identity.' };
    } catch (error) {
      wakeUp = { status: 'unverified', reason: error.message };
    }
  }
  const state = receipt.state === 'ready' && eve.healthy && hindsight.healthy && postgresRunning && schedulerRunning &&
    schedulerState?.state === 'ready' ? 'ready' : 'incomplete';
  await telegramStatus(receipt, notifications, state === 'ready');
  const active = connectionStatus({ notifications, linq: notifications?.linq,
    connections: notifications?.connections ?? selectedConnections({ models: saved?.models, linq: notifications?.linq }) },
    { ...receipt, state });
  return { ...receipt, modelSettings, state, ...active,
    ...(wakeUp ? { dailyWakeUp: wakeUp } : {}),
    ...(receipt.scheduler ? { scheduler: { ...receipt.scheduler, running: schedulerRunning, lifecycle: schedulerState } } : {}),
    ...(receipt.postgres ? { postgres: { ...receipt.postgres, running: postgresRunning } } : {}),
    eve: { ...receipt.eve, ...eve }, hindsight: { ...receipt.hindsight, ...hindsight } };
}
function bindWorkflowData(appRoot, dataDirectory) {
  // Eve 1.11 explicitly supplies its app-local path to Workflow, overriding the SDK env.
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
  if (!existsSync(builtPath)) throw new Error('Run npm run build before npm run start.');
  const config = readJson(builtPath);
  // Never combine an old route with live credentials from a different connection.
  const requested = settings().values;
  if (!isDeepStrictEqual(launchAuthority(config), launchAuthority(buildSettings(requested))))
    throw new Error('Connections or notification settings changed. Rebuild with npm run build before starting Jobber.');
  const routes = config.hindsight.mode === 'managed'
    ? ['mode', 'url', 'python', 'provider', 'model', 'reasoning', 'generationRoute'] : ['mode', 'url'];
  if (routes.some(key => config.hindsight[key] !== requested.hindsight[key])) {
    throw new Error('Hindsight settings changed. Rebuild with npm run build and restart before using the new connection.');
  }
  const nativeBuiltPath = join(appRoot, '.output', 'jobber-native-models.json');
  const nativeBuilt = existsSync(nativeBuiltPath) ? readJson(nativeBuiltPath) : null;
  const path = join(appRoot, 'agent', 'agent.ts');
  const source = { path, sha256: createHash('sha256').update(readFileSync(path)).digest('hex') };
  return { config, nativeModels: { authority: modelSettingsPath() + ':models', definitionSource: source, built: nativeBuilt?.models ?? null, builtSource: nativeBuilt?.source ?? null,
    builtPolicy: nativeBuilt?.declaredPolicy ?? null, builtEvidence: nativeBuilt?.evidence ?? null },
    pendingBuild: JSON.stringify(config) !== JSON.stringify(buildSettings(requested)) || source.sha256 !== nativeBuilt?.source.sha256 };
}
function reportStart(current, alreadyRunning) {
  if (current.state !== 'ready') throw new Error('Jobber is not ready. Run npm run status and inspect the service logs it lists.');
  console.log(`
${alreadyRunning ? 'Jobber is already running.' : 'Jobber is ready.'}

${current.connections.some(item => item.channel === 'terminal') ? 'Start chatting: npm run connect' : 'Check your selected connections in status.'}
Diagnostics:    npm run status`);
  if (current.listenerIssue || current.listener && !current.listener.ready)
    console.warn(current.listenerIssue ?? 'The iMessage listener is unavailable. Check npm run status before stopping and restarting Jobber.');
  if (current.listener?.ready) console.log('The iMessage listener is connected. Send a direct message to check for a reply.');
  for (const item of current.connections.filter(entry => entry.channel === 'telegram'))
    console.log(item.id + '  ' + item.conversation + '. ' + item.next);
  if (current.dailyWakeUp) {
    const wakeUp = current.dailyWakeUp;
    const timing = wakeUp.schedule?.expression;
    console.log(`Wake-up: ${wakeUp.status}${timing ? `; ${timing.type === 'cron' ? timing.cron : timing.at} (${timing.timezone ?? 'UTC'})` : ''}${wakeUp.nextRun ? `; next ${wakeUp.nextRun}` : ''}`);
  }
}
async function start(appRoot) {
  if (existsSync(receiptPath) && readJson(receiptPath).state !== 'stopped') {
    const existing = await status();
    if (existing.state === 'ready') { reportStart(existing, true); return; }
    throw new Error(`The recorded runtime is incomplete. Inspect npm run status and the recorded logs, then npm run stop before restarting. No replacement services were started.`);
  }
  const { config, nativeModels, pendingBuild } = buildState(appRoot);
  const eveEnv = eveEnvironment();
  let enrollment, listenerIssue;
  if (config.linq) {
    try { enrollment = managedEnrollment(config.linq); }
    catch {
      listenerIssue = 'The Linq enrollment does not match private setup. Check the API key and repair linq in setup.';
    }
    if (!eveEnv.LINQ_API_KEY?.trim()) listenerIssue = 'Enter LINQ_API_KEY privately and repair linq in setup.';
  }
  if (!config.linq || listenerIssue) {
    // Protected empty values keep Eve's project loader from restoring an old secret.
    eveEnv.LINQ_API_KEY = '';
    eveEnv.LINQ_WEBHOOK_SECRET = '';
  } else {
    eveEnv.LINQ_API_V3_BASE_URL = 'https://api.linqapp.com/api/partner';
    eveEnv.LINQ_API_V3_LOG = 'off';
  }
  if (pendingBuild) console.error('Settings have pending changes. Starting the recorded build; rebuild and restart to apply requested settings.');
  if (config.hindsight.mode === 'managed') checkManagedLaunch(config.hindsight);
  const port = await availablePort(config.runtime.port, 'Eve');
  bindWorkflowData(appRoot, config.runtime.workflowData);
  const logs = join(home, 'logs'); mkdirSync(logs, { recursive: true });
  const receipt = { state: 'starting', home, appRoot, startedAt: new Date().toISOString(), workflowData: config.runtime.workflowData,
    memory: config.memory, notifications: launchAuthority(config), listenerIssue, pendingBuild, nativeModels, nativeDiagnostics: { logs: join(appRoot, '.eve', 'logs'), traces: join(appRoot, '.eve', 'traces') }, hindsight: { mode: config.hindsight.mode, url: config.hindsight.url, configuration: config.hindsight } };
  const managedMemory = config.hindsight.mode === 'managed';
  if (managedMemory) {
    if (!existsSync(config.hindsight.python)) throw new Error(`Hindsight's existing Python environment is missing at ${config.hindsight.python}. Configure hindsight.python or select external mode; start does not install services.`);
    const endpoint = new URL(config.hindsight.url);
    if (endpoint.origin !== `http://127.0.0.1:${endpoint.port}` || endpoint.pathname !== '/') throw new Error('Managed Hindsight serves http://127.0.0.1:PORT. For an existing remote or differently hosted API, select hindsight.mode=external.');
    await availablePort(Number(endpoint.port), 'Managed Hindsight');
  } else {
    await waitReady(receipt.hindsight, '/health/ready', process.env.HINDSIGHT_API_KEY ? { Authorization: `Bearer ${process.env.HINDSIGHT_API_KEY}` } : {}, 'Connecting to memory...');
  }
  const storage = storageSettings(config);
  const previous = databaseOperation(storage, 'info');
  if (previous.running) throw new Error(`The named jobber pg0 instance at ${storage.pg0Home} is already running outside this receipt. It was not adopted. Inspect that instance's owner first.`);
  credentials();
  saveReceipt(receipt);
  console.error('Starting managed PostgreSQL...');
  const started = databaseOperation({ ...storage, nativeBinary: previous.nativeBinary }, 'start');
  receipt.postgres = { ...databaseProcess(started), instance: 'jobber', mode: 'managed',
    configuration: { pg0Home: storage.pg0Home, pg0Installation: storage.pg0Installation, nativeBinary: started.nativeBinary } };
  // Record actual storage ownership independently of memory mode, before consumers.
  saveReceipt(receipt);
  const { uri } = databaseOperation(receipt.postgres.configuration, 'connection');
  Object.assign(receipt.postgres, await prepareManagedDatabases(uri, managedMemory));
  const schedulerUri = schedulerDatabaseUri(uri);
  const scheduler = await prepareScheduler(schedulerUri);
  if (managedMemory) receipt.hindsight.database = { ...receipt.postgres, name: 'hindsight' };
  saveReceipt(receipt);
  if (managedMemory) await startManagedMemory(appRoot, receipt, uri);
  const url = `http://127.0.0.1:${port}`;
  if (listenerIssue) receipt.notifications.linq = null;
  if (enrollment && !listenerIssue) {
    // Storage and ownership checkpoints remain mandatory. A failed optional
    // relay leaves its cleanup receipt intact and the scheduler can still start.
    const destinationRef = await bindLinqSetup(schedulerUri, enrollment, receipt.notifications);
    console.error('Connecting the iMessage listener...');
    let ownershipFailure;
    try {
      eveEnv.LINQ_WEBHOOK_SECRET = await startLinqListener(appRoot, url, enrollment.line, listener => {
        receipt.listener = { ...listener, destinationRef };
        try { saveReceipt(receipt); }
        catch (error) { ownershipFailure = error; throw error; }
      });
    } catch {
      if (ownershipFailure) throw ownershipFailure;
      eveEnv.LINQ_WEBHOOK_SECRET = '';
      receipt.listenerIssue = 'Linq listener startup failed. Check the private Linq log and API key. Stop Jobber before restarting.';
      saveReceipt(receipt);
    }
  }
  const telegram = await telegramRuntime(receipt, eveEnv);
  receipt.eve = { url, ...await launch(process.execPath,
    [join(appRoot, 'node_modules/eve/bin/eve.js'), 'start', '--host', '127.0.0.1', '--port', String(port)],
    { ...eveEnv, JOBBER_HOME: home, JOBBER_SCHEDULER_DATABASE_URL: schedulerUri,
      JOBBER_NOTIFICATIONS_CONFIG: JSON.stringify(receipt.notifications),
      WORKFLOW_LOCAL_DATA_DIR: config.runtime.workflowData, JOBBER_CONNECTION_PASSWORD: credentials().password }, appRoot, join(logs, 'eve.log')) };
  saveReceipt(receipt);
  await waitReady(receipt.eve, '/eve/v1/health', {}, 'Starting Jobber...');
  const admitted = await health(`${receipt.eve.url}/eve/v1/info`, { Authorization: authorization() });
  if (!admitted.healthy) throw new Error(`Eve is live but native authenticated info failed (${admitted.httpStatus}). Inspect ${receipt.eve.log}.`);
  const schedulesReady = await health(`${receipt.eve.url}/eve/v1/schedules/health`, { Authorization: authorization() });
  if (!schedulesReady.healthy) throw new Error(`Schedule delivery route is not ready (${schedulesReady.httpStatus}). Inspect ${receipt.eve.log}.`);
  receipt.dailyWakeUp = await dailyWakeUp(receipt.eve.url, 'POST');
  saveReceipt(receipt);
  const schedulerStartedAt = new Date().toISOString();
  receipt.scheduler = { ...scheduler, startedAt: schedulerStartedAt, ...await launch(process.execPath,
    [join(appRoot, 'scripts', 'scheduler-worker.mjs')],
    { ...schedulerEnvironment(config), ...telegram.senders, JOBBER_HOME: home, JOBBER_SCHEDULER_DATABASE_URL: schedulerUri, JOBBER_SCHEDULER_BASE_URL: receipt.eve.url,
      JOBBER_NOTIFICATIONS_CONFIG: JSON.stringify(receipt.notifications),
      JOBBER_CONNECTION_PASSWORD: credentials().password }, appRoot, join(logs, 'scheduler.log')) };
  receipt.scheduler.receipt = join(home, `scheduler-worker.${receipt.scheduler.process.pid}.json`);
  saveReceipt(receipt);
  for (;;) {
    if (!ownedProcess(receipt.scheduler.process)) throw new Error(`Scheduler exited before readiness. Inspect ${receipt.scheduler.log}.`);
    const current = existsSync(receipt.scheduler.receipt) ? readJson(receipt.scheduler.receipt) : null;
    if (current?.pid === receipt.scheduler.process.pid && current.at >= schedulerStartedAt) {
      if (current.state === 'ready') break;
      if (current.state === 'failed') throw new Error(`Scheduler failed: ${current.error}`);
    }
    await delay(250);
  }
  await telegram.start(launch, saveReceipt);
  receipt.state = 'ready'; saveReceipt(receipt);
  reportStart(await status(), false);
}
async function stopGroup(service, timeout) {
  if (!service?.process || !ownedProcess(service.process)) return;
  if (service.process.group !== service.process.pid) throw new Error(`Recorded service ${service.process.pid} does not own its process group; no signal sent.`);
  process.kill(-service.process.group, 'SIGTERM');
  console.error(`Waiting for owned process group ${service.process.group} to stop; diagnostics: ${service.log}`);
  const started = Date.now();
  while (ownedProcess(service.process)) {
    if (timeout && Date.now() - started >= timeout) throw new Error('Receiver did not stop. Inspect its log and repeat npm run stop.');
    await delay(250);
  }
}
async function stop() {
  if (!existsSync(receiptPath)) { console.log('Jobber is stopped.'); return; }
  const receipt = readJson(receiptPath);
  if (receipt.state === 'stopped') { console.log('Jobber is stopped.'); return; }
  const shutdownErrors = [];
  receipt.shutdownErrors = [];
  function recordError(stage, error) {
    shutdownErrors.push(error);
    receipt.shutdownErrors.push({ stage, name: error.name, message: error.message, code: error.code, stack: error.stack });
  }
  // Stop long polling before Eve or PostgreSQL. Preserve ownership on timeout.
  for (const receiver of receipt.telegram ?? []) await stopGroup(receiver, 10000);
  if (receipt.scheduler) {
    await stopGroup(receipt.scheduler);
    const closed = existsSync(receipt.scheduler.receipt) ? readJson(receipt.scheduler.receipt) : null;
    if (closed?.pid !== receipt.scheduler.process.pid || closed.at < receipt.scheduler.startedAt || closed.state !== 'closed')
      recordError('scheduler shutdown', new Error(`Scheduler did not record successful native shutdown. Inspect ${receipt.scheduler.log} and ${receipt.scheduler.receipt}.`));
    receipt.scheduler.lifecycle = closed;
    saveReceipt(receipt);
  }
  let cleanupComplete = true;
  if (receipt.listener && !receipt.listener.removal) {
    try {
      try { await stopGroup(receipt.listener); }
      catch (error) { listenerStopFailed(receipt.listener); throw error; }
      receipt.listener.removal = await verifyListenerRemoval(receipt.listener, receipt.notifications.linq.line);
      saveReceipt(receipt);
    } catch (error) { cleanupComplete = false; recordError('Linq shutdown', error); }
  }
  await stopGroup(receipt.eve);
  if (receipt.scheduler && receipt.postgres?.running !== false) {
    // Verification is evidence, not a prerequisite for independent cleanup. An
    // unavailable database is not an observed zero; preserve all errors below.
    // Contracts and the native stopped-database reproduction: ../docs/storage.md.
    receipt.scheduler.connectionsRemaining = null;
    let client;
    try {
      const { Client } = await import('pg');
      const { uri } = databaseOperation(receipt.postgres.configuration, 'connection');
      client = new Client({ connectionString: schedulerDatabaseUri(uri), application_name: 'jobber-schedules-close-check' });
      await client.connect();
      for (;;) {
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
  try { await stopManagedMemory(receipt); }
  catch (error) { cleanupComplete = false; recordError('memory shutdown', error); }
  try {
    const recorded = receipt.postgres ?? receipt.hindsight.database;
    if (recorded || receipt.hindsight.mode === 'managed') {
      // Older receipts stored storage under memory; use them without rewriting history.
      const storage = recorded?.configuration ?? { ...storageSettings({ hindsight: receipt.hindsight.configuration }),
        ...(recorded?.nativeBinary ? { nativeBinary: recorded.nativeBinary } : {}) };
      const database = databaseProcess(databaseOperation(storage, 'info'));
      if (database.running) {
        if (!recorded?.process) throw new Error(`Owned consumers exited but pg0 remains running at ${database.dataDirectory}. Its start was not fully recorded; inspect the runtime receipt before stopping this instance manually.`);
        ownedProcess(recorded.process);
        if (database.process.pid !== recorded.process.pid) throw new Error('The named database has changed process ownership; no stop was sent.');
        databaseOperation(storage, 'stop');
        while (ownedProcess(database.process)) await delay(250);
      }
    }
    if (receipt.postgres) receipt.postgres.running = false;
    if (receipt.hindsight.database) receipt.hindsight.database.running = false;
  } catch (error) { cleanupComplete = false; recordError('PostgreSQL shutdown', error); }
  receipt.state = cleanupComplete ? 'stopped' : 'incomplete';
  if (cleanupComplete) receipt.stoppedAt = new Date().toISOString();
  try { saveReceipt(receipt); }
  catch (error) { recordError('shutdown receipt', error); }
  if (shutdownErrors.length === 1) throw shutdownErrors[0];
  if (shutdownErrors.length > 1) throw new AggregateError(shutdownErrors, 'Jobber shutdown reported multiple failures. Inspect the retained shutdownErrors and service logs.');
  console.log('Jobber stopped. Saved state is preserved.');
}
async function lock(operation) {
  // Stop can be the first operation. Create a private home without changing existing permissions.
  // https://nodejs.org/api/fs.html#fsmkdirsyncpath-options
  mkdirSync(home, { recursive: true, mode: 0o700 });
  if (existsSync(lockPath)) {
    const previous = readJson(lockPath);
    if (ownedProcess(previous.process)) throw new Error(`Another Jobber ${previous.operation} is running (${previous.process.pid}). Wait for it to finish.`);
    unlinkSync(lockPath);
  }
  writeFileSync(lockPath, JSON.stringify({ operation, process: processIdentity(process.pid) }), { flag: 'wx', mode: 0o600 });
}
export async function operate(operation, appRoot) {
  if (operation === 'status') { console.log(JSON.stringify(await status(), null, 2)); return; }
  if (['connect', 'usage', 'remote-info'].includes(operation)) {
    const { terminalOptions, operateTerminal } = await import('./terminal.mjs');
    const options = terminalOptions(operation, process.argv.slice(3));
    if (!options) return;
    const current = await status();
    if (current.state !== 'ready') {
      console.error('Jobber is not ready. Run npm run start, then try again.');
      process.exitCode = 1;
      return;
    }
    if (operation === 'connect' && !current.connections.some(item => item.channel === 'terminal'))
      throw new Error('Select terminal in setup and rebuild before starting a terminal conversation.');
    await operateTerminal(operation, options, current.eve.url, authorization(), current.modelSettings.effective.main);
    return;
  }
  if (!['start', 'stop'].includes(operation)) throw new Error('Unsupported operation. Check the installed Jobber version.');
  await lock(operation);
  try { if (operation === 'start') await start(appRoot); else await stop(); }
  finally { unlinkSync(lockPath); }
}

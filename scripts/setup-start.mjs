import { loginStatus } from './login.mjs';
import { lockActivation } from './activation.mjs';
import { command } from './setup-commands.mjs';
import { modelSettingsReport } from '../models/settings.mjs';
import { conversationNext, modelReadiness } from './model-readiness.mjs';
import { startupProgress } from './setup-progress.mjs';
import { fork, spawnSync } from 'node:child_process';
import { existsSync, lstatSync, readlinkSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { softwareAdvice } from './optional-software.mjs';
import { checkMemorySignIn } from './setup-memory.mjs';
import { launchShell, home } from './settings.mjs';

export const scheduleWarning = 'Couldn’t confirm the heartbeat schedule. It may still run.';
const app = resolve(import.meta.dirname, '..');

// Let each ordinary command load the saved private file afresh. Forwarding its
// values as shell variables would change endpoint and credential precedence.
// Capture native banners separately from the machine-readable setup result.
function launch(operation, stdio, coordinated = false, target) {
  const entry = !coordinated ? 'scripts/jobber.mjs' : operation === 'build' ? 'scripts/build.mjs' : 'scripts/runtime.mjs';
  return spawnSync(process.execPath, [entry, operation, ...(operation === 'start' ? ['--json'] : [])],
    { cwd: app, env: launchShell, stdio, input: target && JSON.stringify(target), encoding: 'utf8' });
}

// The ordinary client needs actual terminal streams. Wait for /exit without
// taking ownership of the running services. https://nodejs.org/api/child_process.html#optionsstdio
export function openTerminal() {
  return launch('connect', 'inherit').status === 0;
}

export function run(operation, coordinated = false, target) {
  return checkedResult(operation, launch(operation, 'pipe', coordinated, target));
}

function checkedResult(operation, result) {
  if (result.status !== 0) {
    // A failed external health check happens before there's a local service
    // log. Return its public category without forwarding native diagnostics.
    const failure = result.stderr?.match(/^Error: External Hindsight is not ready \((Connection refused|\d{3})\)/m);
    if (failure) throw new Error(`External Hindsight is not ready (${failure[1]}). Check its URL, credential and /health/ready endpoint. Start that service and retry setup.`);
    const conflict = result.stderr?.match(/^Error: (Eve|Managed Hindsight) cannot use port (\d+) \(EADDRINUSE\)\.$/m);
    if (conflict) {
      const setting = conflict[1] === 'Eve' ? 'JOBBER_PORT' : 'HINDSIGHT_API_URL';
      throw new Error(`${conflict[1]} cannot use port ${conflict[2]} (EADDRINUSE). Check which process owns the port. Choose a free port with ${setting} and rerun setup.`);
    }
    const failed = `Jobber ${operation} failed (${result.error?.code ?? result.signal ?? result.status}). `;
    const warning = operation === 'refresh-memory'
      ? 'Settings saved. Check memory status and the Hindsight log, then reopen setup to retry Hindsight.'
      : /^Error: Login service (launched|exited)/im.test(result.stderr)
        ? 'The login service launched but Jobber did not start. Check status, the selected installation and private service logs.'
      : /^Error: .*?Login (service|registration)/im.test(result.stderr)
        ? 'Check login registration in your user service manager or turn off login startup in setup. Inspect status before retrying.'
      : /^Error: .*?Linq/im.test(result.stderr)
        ? 'Check Linq status and compare any existing subscriptions before retrying.'
      : /^Error: .*?(PostgreSQL|pg0|database)/im.test(result.stderr)
      ? 'Check the managed PostgreSQL installation, private storage and logs before retrying.'
      : 'Check live status and the private service logs before retrying.';
    const building = operation === 'build';
    const error = new Error(failed + (building ? `Run ${command('build')} in your own terminal to inspect the build error.`
      : warning + `\n${command('status')}`));
    error.ownerAction = building ? 'build' : 'status';
    error.ownerMessage = failed + (building ? 'Inspect the build error privately with' : warning);
    throw error;
  }
  return result.stdout;
}

// Node's child IPC keeps the small fixed stage vocabulary separate from
// native diagnostics and the JSON result. Wait for stream close on failures.
// https://nodejs.org/api/child_process.html#child_processforkmodulepath-args-options
export async function runStage(operation, progress, target) {
  if (!progress) return run(operation, true, target);
  progress.update(operation);
  const entry = operation === 'build' ? 'scripts/build.mjs' : 'scripts/runtime.mjs';
  const args = operation === 'start' ? [operation, '--json'] : [operation];
  const child = fork(entry, args, { cwd: app, env: launchShell, silent: true, execArgv: [] });
  const result = { stdout: '', stderr: '' };
  child.on('message', progress.update);
  child.on('error', error => { result.error = error; });
  child.stdout.setEncoding('utf8').on('data', chunk => {
    if (operation !== 'build') result.stdout += chunk;
  });
  child.stderr.setEncoding('utf8').on('data', chunk => {
    result.stderr = (result.stderr + chunk).slice(-65536);
  });
  child.stdin.on('error', error => { result.error = error; });
  child.stdin.end(target && JSON.stringify(target));
  const interrupt = () => {
    result.interrupted = true;
    child.kill('SIGINT');
  };
  process.once('SIGINT', interrupt);
  try {
    await new Promise(resolve => child.once('close', (status, signal) => {
      Object.assign(result, { status, signal });
      resolve();
    }));
  } finally { process.off('SIGINT', interrupt); }
  if (result.interrupted) throw new Error('Startup interrupted. Check ' + command('status') + ' before retrying.');
  return checkedResult(operation, result);
}

export async function startPrepared(review, completed, inputs, { interactive = false, next, memoryPermission } = {}) {
  if (review.missing.length || review.services.issue) return review;
  const values = inputs.committed();
  if (review.services.install.length || (review.services.managed && !values.hindsight.model))
    return { ...review, status: 'needs-preparation',
      next: review.services.install.length ? review.next : `Resolve the memory model in your own terminal.\n${command('setup')}` };
  if (review.runtime !== 'stopped')
    return { ...review, status: 'stop-required', next: `Check ${command('status')}. Stop the running instance with ${command('stop')} before rebuilding. A running service can still use earlier settings or credentials.` };
  // Reuse only an observed, enabled grant from this visit and this
  // interpreter. Hindsight owns its own account, independent of Eve.
  if (review.memory.chatgpt && memoryPermission !== values.hindsight.python) {
    inputs.verify();
    const pending = await checkMemorySignIn(review, values.hindsight, { interactive });
    if (pending) return pending;
  }
  const release = lockActivation();
  let progress;
  try {
    inputs.verify();
    const native = join(app, '.eve', '.workflow-data');
    const entry = lstatSync(native, { throwIfNoEntry: false });
    if (entry && native !== values.runtime.workflowData && (!entry.isSymbolicLink() || resolve(dirname(native), readlinkSync(native)) !== values.runtime.workflowData))
      throw new Error('This checkout is bound to different Workflow data. Check JOBBER_HOME and the selected checkout before building.');
    if (interactive) progress = startupProgress(next ?? 'Check connections');
    else console.error('Building Jobber…');
    await runStage('build', progress);
    completed.push('build');
    // A model-only writer can publish during the build without activation.
    inputs.verify();
    if (!interactive) console.error('Starting Jobber and checking the services…');
    let current;
    try { current = JSON.parse(await runStage('start', progress)); }
    catch (error) {
      // The new build may resolve a different model. Only report that
      // advisory following a successful build and approval check.
      error.modelReadiness = await modelReadiness(modelSettingsReport(values.models));
      throw error;
    }
    completed.push('start');
    return runningSetup(review, { interactive, current });
  } finally { progress?.finish(completed.includes('start')); release(); }
}

// Only an approved live check or startup reaches this path. Keep the raw
// receipt and the heartbeat payload private. See docs/storage.md#review-and-resume-setup.
export function runningSetup(review, { interactive = true, current = JSON.parse(run('status')) } = {}) {
  if (current.state === 'starting')
    return { ...review, runtime: current.state, runtimeSource: 'live status', status: 'incomplete', next: current.next };
  const checked = { ...review, login: current.login ?? loginStatus(home), terminalUpdates: current.terminalUpdates, modelReadiness: current.modelReadiness, connections: current.connections, destinations: current.destinations, runtime: current.state, runtimeSource: 'live status', heartbeatVerified: Boolean(current.dailyWakeUp && current.dailyWakeUp.status !== 'unverified') };
  if (interactive) {
    const wake = current.dailyWakeUp;
    checked.live = {
      eve: current.eve?.healthy, hindsight: current.hindsight?.healthy, postgres: current.postgres?.running,
      scheduler: current.scheduler?.running && current.scheduler.lifecycle?.state === 'ready',
      alreadyRunning: current.alreadyRunning, pendingBuild: current.pendingBuild, missingCredential: wake?.code === 'missing_credential', heartbeat: wake?.status, missingPreferences: wake?.code === 'missing_preferences',
      origin: current.eve?.url, identity: current.eve?.process, startedAt: current.startedAt, telegram: current.telegram,
      linq: current.linqStatus, linqStatusIssue: current.linqStatusIssue,
      timing: wake?.schedule?.expression, nextRun: wake?.nextRun,
    };
  }
  const withRepairs = message => [message, softwareAdvice(current)].filter(Boolean).join('\n');
  if (['missing_preferences', 'missing_credential'].includes(current.dailyWakeUp?.code))
    return { ...checked, status: 'incomplete', next: withRepairs(current.dailyWakeUp.reason) };
  if (current.state !== 'ready' || !current.eve?.healthy || !current.hindsight?.healthy ||
      !current.postgres?.running || !current.scheduler?.running || current.pendingBuild || !current.dailyWakeUp)
    return { ...checked, status: 'incomplete', next: withRepairs(`Check ${command('status')} for service health and schedule identity. Stop the instance before rebuilding.`) };
  return { ...checked, status: 'ready', next: withRepairs([checked.heartbeatVerified ? '' : scheduleWarning, conversationNext(current),
    `Check each connection in ${command('status')}. Use ${command('stop')} to stop background work.`].filter(Boolean).join(' ')) };
}

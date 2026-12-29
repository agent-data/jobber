import { loginStatus } from './login.mjs';
import { lockActivation } from './activation.mjs';
import { command } from './setup-commands.mjs';
import { modelSettingsReport } from '../models/settings.mjs';
import { conversationNext, modelReadiness } from './model-readiness.mjs';
import { spawnSync } from 'node:child_process';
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
  const result = launch(operation, 'pipe', coordinated, target);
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

export async function startPrepared(review, completed, inputs, { interactive = false } = {}) {
  if (review.missing.length || review.services.issue) return review;
  const values = inputs.committed();
  if (review.services.install.length || (review.services.managed && !values.hindsight.model))
    return { ...review, status: 'needs-preparation',
      next: review.services.install.length ? review.next : `Resolve the memory model in your own terminal.\n${command('setup')}` };
  if (review.runtime !== 'stopped')
    return { ...review, status: 'stop-required', next: `Check ${command('status')}. Stop the running instance with ${command('stop')} before rebuilding. A running service can still use earlier settings or credentials.` };
  if (review.memory.chatgpt) {
    inputs.verify();
    const pending = await checkMemorySignIn(review, values.hindsight, { interactive });
    if (pending) return pending;
  }
  const release = lockActivation();
  try {
    inputs.verify();
    const native = join(app, '.eve', '.workflow-data');
    const entry = lstatSync(native, { throwIfNoEntry: false });
    if (entry && native !== values.runtime.workflowData && (!entry.isSymbolicLink() || resolve(dirname(native), readlinkSync(native)) !== values.runtime.workflowData))
      throw new Error('This checkout is bound to different Workflow data. Check JOBBER_HOME and the selected checkout before building.');
    console.error('Building Jobber…');
    run('build', true);
    completed.push('build');
    // A model-only writer can publish during the build without activation.
    inputs.verify();
    console.error('Starting Jobber and checking the services…');
    let current;
    try { current = JSON.parse(run('start', true)); }
    catch (error) {
      // The new build may resolve a different model. Only report that
      // advisory following a successful build and approval check.
      error.modelReadiness = await modelReadiness(modelSettingsReport(values.models));
      throw error;
    }
    completed.push('start');
    return runningSetup(review, { interactive, current });
  } finally { release(); }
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
      origin: current.eve?.url, startedAt: current.startedAt, telegram: current.telegram,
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

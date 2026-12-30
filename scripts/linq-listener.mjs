import { command } from './setup-commands.mjs';
import { spawn } from 'node:child_process';
import { hash, randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { linqExecutable } from './optional-software.mjs';
import { processIdentity, ownedProcess } from './process-identity.mjs';
import { platformEnvironment } from './service-environment.mjs';
import { subscriptionClient } from './linq-setup.mjs';
import { channelRegistration } from './channel-registrations.mjs';
import { home } from './settings.mjs';

const history = join(home, 'logs', 'linq.log');

// The CLI writes its own transitions after the launcher exits. Keep only the
// receipt name and lifecycle fields here, never the receipt or raw error.
function recordEvent(log, pid, state, status) {
  const event = { at: new Date().toISOString(), listener: basename(log), pid, state,
    ...(Number.isInteger(status) && { httpStatus: status }) };
  try {
    mkdirSync(dirname(history), { recursive: true, mode: 0o700 });
    appendFileSync(history, JSON.stringify(event) + '\n', { mode: 0o600, flush: true });
  } catch { console.error('Cannot update the private Linq log. Check free space and permissions in JOBBER_HOME/logs.'); }
}

function lifecycle(listener) {
  if (!existsSync(listener.log)) return null;
  const record = JSON.parse(readFileSync(listener.log, 'utf8'));
  if (record.pid !== listener.process.pid) throw new Error('Linq listener ownership changed. Check the private listener receipt.');
  return record;
}

export function listenerStatus(listener) {
  const record = lifecycle(listener);
  const running = Boolean(ownedProcess(listener.process, listener.log));
  return { ...listener, running, ready: running && record?.state === 'connected',
    state: running ? record?.state ?? 'starting' : 'stopped',
    historyIncomplete: record?.historyIncomplete, lastEvent: record?.state, at: record?.at, httpStatus: record?.httpStatus };
}

// Do not use CLI output, a profile, or inherited SDK settings. Keep registration
// behind a process-ownership checkpoint. See docs/linq.md for the IPC contract.
export async function startLinqListener(appRoot, url, line, record, { registration, keyName = 'LINQ_API_KEY', id = 'linq' } = {}) {
  // Keep the exact verified copy even if setup switches the current link.
  const executable = linqExecutable(appRoot);
  const directory = join(home, 'linq-listener');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  mkdirSync(dirname(history), { recursive: true, mode: 0o700 });
  const log = join(directory, randomUUID() + '.json');
  const target = url + (registration ? channelRegistration({ channel: 'linq', registration }).route : '/eve/v1/linq');
  const events = ['message.received', 'reaction.added', 'reaction.removed'];
  const token = process.env[keyName];
  const env = { ...platformEnvironment(), HOME: directory, XDG_CONFIG_HOME: directory, XDG_CACHE_HOME: directory,
    XDG_DATA_HOME: directory, LINQ_TELEMETRY: '0', NO_UPDATE_NOTIFIER: '1',
    JOBBER_LINQ_STATUS: log, JOBBER_LINQ_HISTORY: history, LINQ_TOKEN: token };
  const child = spawn(process.execPath, [executable,
    'webhooks', 'listen', '--events', events.join(','), '--forward-to', target],
    { cwd: directory, env, detached: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
  let timer;
  try {
    return await new Promise((resolve, reject) => {
      let listener;
      const failure = () => reject(new Error(`Linq listener startup failed. Check ${command('status')} and your API key. Run ${command('stop')} before restarting.`));
      child.once('error', failure);
      child.once('exit', failure);
      // Native relay handshake allows 10 s, then one 60 s creation request.
      timer = setTimeout(failure, 90_000);
      child.on('message', data => {
        try {
          if (!listener && data === 'waiting') {
            const identity = processIdentity(child.pid);
            if (!identity || identity.group !== child.pid) return failure();
            listener = { process: identity, log, target, id, line, events, keyName, ...(token && { keyHash: hash('sha256', token) }) };
            record(listener);
            child.send(line);
            return;
          }
          const current = listener && lifecycle(listener);
          if (current?.state !== 'connected' || !current.subscription?.id || current.subscription.id !== data?.id ||
              !Number.isFinite(Date.parse(current.subscription.createdAt)) ||
              current.subscription.line !== line || !sameEvents(current.subscription.events, events) ||
              !current.subscription.target?.startsWith('https://webhook.linqapp.com/relay/') ||
              typeof data.secret !== 'string' || !data.secret.trim()) return failure();
          resolve(data.secret);
        } catch (error) { reject(error); }
      });
    });
  } catch (error) {
    recordEvent(log, child.pid, 'startup_failed');
    throw error;
  } finally {
    clearTimeout(timer);
    if (child.connected) child.disconnect();
    child.unref();
  }
}

// Keep failures before verification visible even on a later successful stop.
export function listenerStopFailed(listener) {
  recordEvent(listener.log, listener.process.pid, 'stop_failed');
}

// The native SIGTERM handler attempts deletion and swallows errors. A matching
// creation receipt followed by same-key 404 is the removal check. See docs/linq.md.
export async function verifyListenerRemoval(listener, line) {
  try {
    delete listener.ambiguousNotFound;
    const outcome = await checkRemoval(listener, line);
    recordEvent(listener.log, listener.process.pid, outcome);
    return outcome;
  } catch (error) {
    recordEvent(listener.log, listener.process.pid, 'removal_unverified');
    throw error;
  }
}

function sameEvents(actual, expected) {
  return actual?.length === expected.length && expected.every(event => actual.includes(event));
}

async function checkRemoval(listener, line = listener.line) {
  if (ownedProcess(listener.process, listener.log)) throw new Error('Stop the owned Linq listener before checking its subscription.');
  const record = lifecycle(listener);
  if (['waiting', 'connecting', 'rejected'].includes(record?.state)) return 'not_registered';
  const saved = record?.subscription;
  if (!saved?.target?.startsWith('https://webhook.linqapp.com/relay/') ||
      (record.state !== 'creating' && (!saved.id || !Number.isFinite(Date.parse(saved.createdAt)))))
    throw new Error('Linq ownership is uncertain. Check the private listener receipt and Linq registration before restarting.');
  const events = listener.events ?? ['message.received']; // Preview receipts predate reaction support.
  if (listener.events && (saved.line !== line || !sameEvents(saved.events, events)))
    throw new Error('The Linq listener receipt does not match the selected line or event filters.');
  const subscriptions = subscriptionClient(listener);
  const options = { maxRetries: 0, timeout: 15_000 };
  // Before the provider returns an ID, the private relay target is the only
  // correlation. Linq exposes one account list, no by-target GET. Never delete by URL.
  if (record.state === 'creating') {
    let result;
    try { result = await subscriptions.list(options); }
    catch (error) {
      recordEvent(listener.log, listener.process.pid, 'list_failed', error.status);
      throw new Error(`Cannot verify the interrupted registration. Check the connection and run ${command('stop')} again.`);
    }
    if (result.subscriptions.some(entry => entry.target_url === saved.target))
      throw new Error(`Linq still lists the interrupted registration. Check the exact relay target with Linq before repeating ${command('stop')}.`);
    return 'target_absent';
  }
  async function retrieve() {
    try { return await subscriptions.retrieve(saved.id, options); }
    catch (error) {
      if (error.status === 404 && error.code === 2010) {
        listener.removalProof = '2010';
        return null;
      }
      // Preserve the original stop result. Uninstall additionally checks
      // the account list for a missing code or the ambiguous GET example.
      if (error.status === 404 && (error.code === undefined || error.code === 2001)) {
        listener.ambiguousNotFound = true;
        if (error.code === undefined) return null;
      }
      recordEvent(listener.log, listener.process.pid, 'retrieve_failed', error.status);
      throw new Error('Cannot verify Linq removal' + (error.status ? ' (HTTP ' + error.status + ')' : '') +
        `. Check the connection and run ${command('stop')} again.`);
    }
  }
  const current = await retrieve();
  if (!current) return 'removed';
  if (current.id !== saved.id || current.created_at !== saved.createdAt || current.target_url !== saved.target ||
      !sameEvents(current.subscribed_events, events) || current.phone_numbers?.length !== 1 || current.phone_numbers[0] !== line)
    throw new Error('The Linq subscription changed. Check its owner and target. Jobber did not request further removal.');
  let failure;
  try { await subscriptions.delete(saved.id, options); }
  catch (error) {
    recordEvent(listener.log, listener.process.pid, 'fallback_delete_failed', error.status);
    failure = error.status ? 'HTTP ' + error.status : 'request failed';
  }
  if (await retrieve()) throw new Error('The owned Linq subscription remains' + (failure ? ' (' + failure + ')' : '') +
    `. Verify the registration and run ${command('stop')} again.`);
  return 'removed';
}

export function listenerAccount(listener) {
  return listener.keyHash ?? listener.keyName;
}

// Only the exact subscription ID can settle an ambiguous or older 404.
// The account list includes inactive entries. Never delete from this read.
export async function confirmListenerAbsence(listener, accounts) {
  const saved = lifecycle(listener)?.subscription;
  if (!saved?.id || !saved.target?.startsWith('https://webhook.linqapp.com/relay/'))
    throw new Error('Cannot verify the original managed subscription.');
  const subscriptions = subscriptionClient(listener);
  const key = listenerAccount(listener);
  if (!accounts.has(key)) accounts.set(key, subscriptions.list({ maxRetries: 0, timeout: 15_000 }));
  const result = await accounts.get(key);
  if (!result.subscriptions.every(item => item.id && item.id !== saved.id && item.target_url !== saved.target))
    throw new Error('The original subscription or target is still listed.');
  recordEvent(listener.log, listener.process.pid, 'absence_confirmed');
}

import { command } from './setup-commands.mjs';
import { hash } from 'node:crypto';
import { linqConnections, linqRuntimeKeys } from '../notifications/destination.mjs';
import { createStorage } from '../scheduling/runtime.mjs';
import { readSettingsFile } from './settings.mjs';
import { LinqSoftwareError } from './optional-software.mjs';
import { linqInputs } from './linq-settings.mjs';
import { managedEnrollment } from './linq-setup.mjs';
import { bindLinqSetup } from './linq-enrollment.mjs';
import { confirmListenerAbsence, listenerAccount, listenerStatus, listenerStopFailed, startLinqListener, verifyListenerRemoval } from './linq-listener.mjs';

// Keep private subscription ownership even across removal or a stopped runtime.
// The preview stored only one listener and kept its line in the authority.
export function ownedListeners(receipt) {
  if (receipt?.linqListeners) return receipt.linqListeners;
  if (!receipt?.listener) return [];
  return [Object.assign(receipt.listener, { id: 'linq', line: receipt.notifications?.linq?.line })];
}

// One test for outstanding work across public status, start and stop.
// Uninstall additionally verifies older 404s before retiring a credential.
export function pendingListener(item) {
  return item.cleanupPending || !item.removal;
}

// An older stop could report removal for an HTTP 404 without an API
// code. Require positive evidence before retiring the original key.
export function needsRemovalCheck(item) {
  if (pendingListener(item)) return true;
  if (['target_absent', 'not_registered'].includes(item.removal)) return false;
  return item.removal !== 'removed' || !['2010', 'account-list'].includes(item.removalProof);
}

function pendingAccountCheck(item) {
  return item.cleanupPending && item.ambiguousNotFound;
}

// Retain the original identity and key for a list-only retry, even
// when an older receipt claimed success without a subscription code.
function keepAccountPending(item) {
  delete item.removal;
  delete item.removalProof;
  item.cleanupPending = true;
  item.ambiguousNotFound = true;
}

async function checkAccount(item, accounts) {
  try { await confirmListenerAbsence(item, accounts); }
  catch {
    keepAccountPending(item);
    throw new Error(`Linq removal unverified. Check the connection and original key, then repeat ${command('stop')}.`);
  }
  item.removal = 'removed';
  item.removalProof = 'account-list';
  delete item.cleanupPending;
  delete item.ambiguousNotFound;
}

// A foreground stop can finish with a bare 404 and exit. Confirm only
// ambiguous observations, once per account, after local shutdown.
export async function confirmLinqRemoval(receipt, save, beforeForegroundStop) {
  const accounts = new Map();
  const listeners = ownedListeners(receipt);
  const ambiguous = listeners.filter(item => needsRemovalCheck(item) &&
    (item.removal === 'removed' || item.ambiguousNotFound));
  if (ambiguous.length) {
    // Only a prior pending check reached the account list in the foreground.
    // A new 404 in that process still needs its first verification. See docs/linq.md.
    const prior = new Set(ownedListeners(beforeForegroundStop).filter(pendingAccountCheck).map(item => item.log));
    const failed = new Set(ambiguous.filter(item => prior.has(item.log) && pendingAccountCheck(item) &&
      receipt.shutdownErrors?.some(error => error.stage === 'Linq shutdown ' + item.id)).map(listenerAccount));
    // An already pending failure needs neither another request nor a receipt rewrite.
    const work = ambiguous.filter(item => !pendingAccountCheck(item) || !failed.has(listenerAccount(item)));
    if (!work.length) return false;
    await Promise.allSettled(work.map(item => failed.has(listenerAccount(item))
      ? keepAccountPending(item) : checkAccount(item, accounts)));
    receipt.shutdownErrors = (receipt.shutdownErrors ?? []).filter(error =>
      !ambiguous.some(item => !needsRemovalCheck(item) && error.stage === 'Linq shutdown ' + item.id));
    save(receipt);
  }
  return !listeners.some(needsRemovalCheck);
}

export function publicLinqStatus(receipt) {
  const listeners = ownedListeners(receipt);
  delete receipt.linqListeners;
  delete receipt.listener;
  const cleanup = [];
  for (const item of listeners) {
    if (!pendingListener(item)) continue;
    if (item.cleanupPending) {
      cleanup.push({ id: item.id, log: item.log, next: `Linq removal unverified. Restore the original key and run ${command('stop')}.` });
      continue;
    }
    const status = (receipt.linqStatus ??= {})[item.id] ??= {};
    try {
      const { running, ready, state, historyIncomplete, lastEvent, at, httpStatus } = listenerStatus(item);
      const listener = { log: item.log, running, ready: ready && !status.issue, state, historyIncomplete, lastEvent, at, httpStatus };
      status.listener = listener;
      if (item.id === 'linq') receipt.listener = listener;
    } catch {
      status.issue = 'Listener status unavailable. Check its private receipt before restarting.';
    }
  }
  if (cleanup.length) receipt.linqCleanup = cleanup;
}

// Pending first contact can become bound after launch. Query only when status
// needs a fresh answer, using the same discovery path as Jobber.
export async function refreshLinqStatus(uri, authority, status) {
  const store = createStorage(uri, { applicationName: 'jobber-linq-status', schedule: false, supervise: false, migrate: false });
  try {
    for (const entry of await store.notifications.destinations.list(authority)) {
      if (entry.kind === 'linq' && status[entry.connection_id]) status[entry.connection_id].destinationRef = entry.destination_ref;
    }
  } finally { await store.close(); }
}

// Check each account independently. Durable local ownership is mandatory even
// when listener startup fails. See docs/linq.md for handoff and recovery.
export async function startLinqConnections(root, url, uri, receipt, env, save) {
  const authority = receipt.notifications;
  const saved = readSettingsFile();
  const listeners = receipt.linqListeners ??= [];
  const statuses = receipt.linqStatus = {};
  Object.assign(env, { LINQ_API_KEY: '', LINQ_WEBHOOK_SECRET: '', LINQ_API_V3_CUSTOM_HEADERS: '',
    LINQ_API_V3_BASE_URL: 'https://api.linqapp.com/api/partner', LINQ_API_V3_LOG: 'off' });
  const starts = [];
  for (const { id, registration, linq, updates } of linqConnections(authority)) {
    const status = statuses[id] = {};
    const names = linqInputs(id);
    const keys = linqRuntimeKeys(registration);
    const token = process.env[names.key];
    const secret = process.env[names.secret];
    env[keys.key] = '';
    env[keys.secret] = '';
    const current = saved.connections?.find(item => item.id === id);
    const privateLine = current?.linq;
    let proof;
    try {
      if (!token?.trim()) throw new Error('missing_key');
      if (current?.updates !== updates) throw new Error('account_changed');
      // A stale build must never pair an older recipient with another
      // account's replacement credentials or the preview's manual mode.
      if (linq.numberId) {
        if (privateLine?.keyHash !== hash('sha256', token) || current.registration !== registration ||
            ['line', 'numberId', 'manual', 'ownerId', 'chatId', 'pendingId'].some(field => privateLine[field] !== linq[field]))
          throw new Error('account_changed');
        if (linq.chatId) proof = linq;
        if (linq.pendingId && updates !== false) env['JOBBER_LINQ_PENDING_' + linq.pendingId] = privateLine.phoneHash;
        status.manual = linq.manual;
      } else {
        if (saved.linq?.ownerId !== linq.ownerId || saved.linq?.line !== linq.line) throw new Error('legacy_account_changed');
        proof = managedEnrollment(linq);
        status.manual = !proof;
        if (proof) authority.linq = { ...linq, chatId: proof.chatId };
      }
    } catch {
      status.issue = status.deliveryIssue = 'Check the private Linq key and saved choice for ' + id + '. Rebuild after changes.';
      authority.connections = authority.connections.map(entry => entry.id === id ? { id, channel: 'linq', updates } : entry);
      if (id === 'linq') authority.linq = null;
      continue;
    }
    env[keys.key] = token;
    if (proof && updates !== false) {
      try { status.destinationRef = await bindLinqSetup(uri, proof, authority); }
      catch { status.deliveryIssue = 'Could not bind this direct conversation. Check storage and repair ' + id + '.'; }
    }
    if (listeners.some(item => item.line === linq.line && pendingListener(item))) {
      status.issue = `Linq cleanup is pending on this line. Verify the prior subscription and run ${command('stop')}.`;
    } else if (status.manual || secret?.trim()) {
      if (secret?.trim() && status.manual) env[keys.secret] = secret;
      else status.issue = 'The saved Linq mode and webhook secret differ. Repair ' + id + ' before connecting.';
    } else starts.push(async () => {
      let ownershipFailure;
      try {
        env[keys.secret] = await startLinqListener(root, url, linq.line, listener => {
          listeners.push(listener);
          try { save(receipt); }
          catch (error) { ownershipFailure = error; throw error; }
        }, { id, registration, keyName: names.key });
      } catch (error) {
        if (ownershipFailure) throw ownershipFailure;
        status.issue = error instanceof LinqSoftwareError ? error.startupIssue
          : 'Listener startup failed. Check the private Linq log and API key. Stop Jobber before restarting.';
      }
    });
  }
  // Each CLI has its own 90 s startup bound. Wait for all before continuing
  // or surfacing a failed local checkpoint to the launcher.
  const results = await Promise.allSettled(starts.map(start => start()));
  const failed = results.find(result => result.status === 'rejected');
  if (failed) throw failed.reason;
}

export async function stopLinqConnections(receipt, stopGroup, save, recordError, removing) {
  const accounts = new Map();
  let stopped = true;
  const listeners = ownedListeners(receipt);
  receipt.linqListeners = listeners;
  delete receipt.listener;
  await Promise.all(listeners.filter(pendingListener).map(async item => {
    try {
      try { await stopGroup(item, 20_000); }
      catch (error) {
        stopped = false;
        listenerStopFailed(item);
        throw error;
      }
      if (pendingAccountCheck(item)) {
        // Uninstall owns its single account check after local shutdown.
        if (removing) return;
        await checkAccount(item, accounts);
      } else {
        item.cleanupPending = true;
        item.removal = await verifyListenerRemoval(item);
        delete item.cleanupPending;
      }
    } catch (error) { recordError('Linq shutdown ' + item.id, error); }
    try { save(receipt); }
    catch (error) { stopped = false; recordError('Linq shutdown receipt', error); }
  }));
  return stopped;
}

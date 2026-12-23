import { openTelegram } from './telegram.mjs';
import { openOpenCode } from './opencode.mjs';
import { openCodex } from './codex.mjs';
import { openOpenClaw } from './openclaw.mjs';
import { openHermes } from './hermes.mjs';
import { openTerminal } from './terminal.mjs';
import { openLinq } from './linq.mjs';
import { hermesSecret } from './hermes-configuration.mjs';
import { configuredDestinations } from './destination.mjs';
import { recoveryQueue } from './store.mjs';

/** Extend the existing pg-boss owner. There is no notification daemon or model call here. */
export async function startNotifications(store, config, event) {
  store.boss.previewSchedule(config.recoveryCron, { count: 1 });
  const recover = async () => {
    const start = performance.now();
    const result = await store.notifications.recover();
    if (result.pending) event('notification.recovery', { ...result, durationMs: performance.now() - start });
    return result;
  };
  await store.boss.schedule(recoveryQueue, config.recoveryCron, {}, {
    key: 'pending-originals', singletonKey: 'pending-originals', missed: 'once',
  });
  await recover();
  await store.boss.work(recoveryQueue, recover);
  // Background delivery always has its own queue, independent of the configured host.
  // Only the still-authorized prior recipient can retain ownership of legacy jobs.
  const configuredBackground = configuredDestinations(config).filter(item => !['claude', 'mcp-events'].includes(item.kind));
  const queues = await store.notifications.consumerQueues(null, event, configuredBackground);
  for (const queue of queues) await store.boss.work(queue, { includeMetadata: true }, async ([job]) => {
    const state = await store.notifications.begin(job);
    if (!state.attempt) return { delivery: state.delivery };
    const { original, attempt } = state;
    let connection, submitting = state.delivery === 'uncertain', failure;
    try {
      const destination = await store.notifications.destinations.validate(original.destination, config);
      // Explicit cases prevent an unimplemented channel from falling through to Codex.
      const adapters = { telegram: openTelegram, terminal: openTerminal, linq: openLinq, openclaw: openOpenClaw, hermes: openHermes, opencode: openOpenCode, codex: openCodex };
      const openAdapter = adapters[destination.kind];
      if (!openAdapter) throw new Error(`The ${destination.kind} notification sender is not installed. The original remains retained.`);
      if (destination.kind === 'hermes') hermesSecret(destination);
      connection = await openAdapter(destination, job.signal, destination.kind === 'linq' ? config : store.notifications);
      let evidence;
      if (submitting) {
        evidence = await connection.reconcile(original, attempt.id, attempt.boundary);
        if (!evidence.length) throw new Error('No matching host custody was observed. The previous submission remains uncertain and will not be resent.');
      } else {
        const boundary = await connection.boundary();
        if (!await store.notifications.submitting(original.id, attempt.id, boundary)) return { delivery: 'superseded' };
        submitting = true;
        evidence = [await connection.enqueue(original, attempt.id)];
      }
      await store.notifications.accepted(original.id, attempt.id, evidence);
      // Complete receipts belong to the durable attempt; routine events correlate
      // that evidence without duplicating provider bodies or retained content.
      event('notification.accepted', { id: original.id, attemptId: attempt.id,
        destinationRef: original.destination_ref, adapter: destination.kind, evidenceCount: evidence.length });
      return { delivery: 'accepted' };
    } catch (error) {
      failure = error;
      // A failed reconciliation cannot prove the earlier submission never happened.
      const definitelyUnsent = state.delivery !== 'uncertain' && (!submitting || error.definitelyUnsent === true);
      try { await store.notifications.failed(original.id, attempt.id, error, definitelyUnsent); }
      catch (recordError) {
        // Keep evidence failure in the propagated chain if owned cleanup also fails.
        failure = new AggregateError([error, recordError], 'Notification attempt failed and its error could not be retained.');
        throw failure;
      }
      event('notification.failed', { id: original.id, attemptId: attempt.id, definitelyUnsent, error: error.message });
      throw error;
    } finally {
      if (connection) {
        try { await connection.close(); }
        catch (error) {
          if (failure) throw new AggregateError([failure, error], 'Notification attempt and host connection cleanup failed.');
          throw error;
        }
      }
    }
  });
}

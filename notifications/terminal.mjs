import { Client } from 'eve/client';
import { delivery, emptySessionView, foldEvents, reply, turn } from 'eve/events';
import { readSessionEvents } from '../models/context.mjs';
import { requiredRuntime } from '../scheduling/runtime.mjs';

export function openTerminal({ ownerId, sessionId }, signal) {
  const baseUrl = requiredRuntime('JOBBER_SCHEDULER_BASE_URL');
  const authorization = 'Basic ' + Buffer.from(ownerId + ':' + requiredRuntime('JOBBER_CONNECTION_PASSWORD')).toString('base64');
  const headers = { authorization };
  const evidence = deliveryId => ({ adapter: 'terminal', sessionId, deliveryId, outcome: 'handled', literalReply: true });
  return {
    async boundary() {
      // Native HTTP membership check before submission. Save a cursor so recovery
      // need only read this attempt's suffix, never the entire conversation.
      const url = baseUrl + '/eve/v1/session/' + encodeURIComponent(sessionId) + '/stream?includeTailIndex=1&startIndex=-1';
      const response = await fetch(url, { headers, signal, redirect: 'error' });
      await response.body?.cancel();
      const tail = response.headers.get('x-eve-stream-tail-index');
      if (!response.ok || tail === null || !Number.isSafeInteger(Number(tail)) || Number(tail) < -1)
        throw new Error('The selected terminal session is unavailable. The original remains saved.');
      return { kind: 'terminal', sessionId, startIndex: Number(tail) + 1 };
    },
    async enqueue(original, attemptId) {
      const response = await fetch(baseUrl + '/eve/v1/terminal/deliver', {
        method: 'POST', signal, redirect: 'error', headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify({ id: original.id, attemptId }),
      });
      if (!response.ok) throw new Error('Terminal submission returned HTTP ' + response.status + '. Check the retained attempt.');
      const result = await response.json();
      if (result.status === 'inactive')
        throw Object.assign(new Error('Eve refused the inactive terminal session.'), { definitelyUnsent: true });
      if (result.status !== 'settled' || result.outcome !== 'handled' || result.sessionId !== sessionId || !result.deliveryId)
        throw new Error('Terminal reply is unconfirmed. Jobber will check the saved receipt without resending.');
      return evidence(result.deliveryId);
    },
    async reconcile(original, _attemptId, boundary) {
      if (boundary?.sessionId !== sessionId || !boundary.deliveryId) return [];
      const target = new Client({ baseUrl, headers }).sessions.attach(sessionId);
      const events = await readSessionEvents(target, boundary.startIndex, signal);
      const view = foldEvents(emptySessionView(), events);
      const row = delivery(view, boundary.deliveryId);
      if (!row?.reply || row.status !== 'settled' || row.outcome !== 'handled' || !row.turnId
          || turn(view, row.turnId)?.outcome !== 'completed') return [];
      const parts = reply(view, row.turnId);
      return parts.length === 1 && parts[0].kind === 'text' && parts[0].value === original.message
        ? [evidence(boundary.deliveryId)] : [];
    },
    async close() {},
  };
}

import { Client, ClientError, SessionNotActiveError } from 'eve/client';
import { defineChannel, POST } from 'eve/channels';
import { routeAuth } from 'eve/channels/auth';
import { emptySessionView, foldEvents, session } from 'eve/events';
import { lastContext, readSessionEvents } from '../../models/context.mjs';
import { z } from 'zod';
import { localAuthentication } from '../lib/local-auth';
import { runtimeNotifications } from '../../notifications/destination.mjs';
import { requiredRuntime, terminalBindings, claimTerminal, terminalAdmission } from '../../scheduling/runtime.mjs';

// Jobber's interactive transport can be disconnected independently of the
// shared owner password. Keep Eve's routeAuth challenge before this check.
// https://www.rfc-editor.org/rfc/rfc9110.html#section-15.5.4
const disconnected = () => Response.json({ error: 'Select terminal in setup and rebuild Jobber.' }, { status: 403 });
const unavailable = () => Response.json({ error: 'Session unavailable. Check the ID and use the same Jobber home.' }, { status: 404 });
const ended = () => Response.json({ error: 'This session has ended. Run npm run connect to start a new one.' }, { status: 410 });

// Use the launcher's loopback port, never the incoming Host. See docs/terminal.md.
function localClient(request: Request) {
  const baseUrl = 'http://127.0.0.1:' + requiredRuntime('PORT');
  const headers = { authorization: request.headers.get('authorization')! };
  return { client: new Client({ baseUrl, headers }), baseUrl, headers };
}

export default defineChannel({
  routes: [
    POST('/eve/v1/terminal/deliver', async (request, { attachSession }) => {
      const caller = await routeAuth(request, localAuthentication);
      if (caller instanceof Response) return caller;
      if (!runtimeNotifications().terminalOwner) return disconnected();
      const input = z.strictObject({ id: z.uuid(), attemptId: z.uuid() }).safeParse(await request.json());
      if (!input.success) return Response.json({ error: 'An original and attempt ID are required.' }, { status: 400 });
      const { id, attemptId } = input.data;
      const original = await claimTerminal(id, attemptId, caller.principalId);
      if (!original) return Response.json({ error: 'This terminal attempt is unavailable or already claimed.' }, { status: 409 });
      const { attributes, authenticator, principalId, principalType } = caller;
      const auth = { attributes, authenticator, principalId, principalType };
      let sent;
      try {
        sent = await attachSession(original.sessionId).reply(original.message, { auth, idempotencyKey: 'jobber:terminal:' + id });
      } catch (error) {
        if (SessionNotActiveError.is(error)) return Response.json({ status: 'inactive' });
        throw error;
      }
      const receipt = { sessionId: sent.sessionId, deliveryId: sent.deliveryId };
      await terminalAdmission(id, attemptId, receipt);
      // Busy sessions queue the reply. Bound this read only, never cancel or
      // resubmit the delivery. The worker can reconcile via the saved IDs.
      const signal = AbortSignal.timeout(2000);
      try {
        const result = await sent.result({ signal });
        const settled = result.sessionId === receipt.sessionId && result.deliveryId === receipt.deliveryId
          && result.status === 'completed' && result.outcome === 'handled' && result.reply === original.message;
        return Response.json({ ...receipt, status: settled ? 'settled' : 'unconfirmed', outcome: result.outcome });
      } catch (error) {
        if (!signal.aborted) throw error;
        return Response.json({ ...receipt, status: 'queued' });
      }
    }),
    POST('/eve/v1/terminal/session', async request => {
      const auth = await routeAuth(request, localAuthentication);
      if (auth instanceof Response) return auth;
      if (!runtimeNotifications().terminalOwner) return disconnected();
      const { sessionId, usage } = z.strictObject({ sessionId: z.string().min(1).optional(), usage: z.boolean().optional() }).parse(await request.json());
      if (usage && !sessionId) return unavailable();
      const bindings = await terminalBindings();
      const { client, baseUrl, headers } = localClient(request);
      const target = sessionId ? client.sessions.attach(sessionId) : (await client.sessions.create()).session;
      const destination = { kind: 'terminal' as const, ownerId: auth.principalId, sessionId: target.id };
      if (sessionId) {
        const saved = await bindings.terminal(destination, runtimeNotifications());
        if (!saved) return unavailable();
        // Usage reads the authorized HTTP history directly and does not mark the terminal active.
        if (usage) return Response.json({ id: sessionId });
        if (saved.ended) return ended();
      }
      // The first authenticated read of an idle session normally has zero events.
      let events;
      try {
        events = await readSessionEvents(target, 0, request.signal);
      } catch (error) {
        if (ClientError.is(error) && error.code === 'session_expired') {
          await bindings.endTerminal(target.id);
          return ended();
        }
        return unavailable();
      }
      const view = foldEvents(emptySessionView(), events);
      const state = session(view);
      if (state.parent) return unavailable();
      if (state.status === 'ended') {
        await bindings.endTerminal(target.id);
        return ended();
      }
      if (sessionId) {
        // A stranded session still allows archived reads. Check live admission
        // at the tail without waiting for the first event of an idle session.
        const live = await fetch(baseUrl + '/eve/v1/session/' + encodeURIComponent(target.id) + '/stream?startIndex=' + target.state.streamIndex,
          { headers, redirect: 'error', signal: request.signal });
        if (live.status === 409 && (await live.json()).code === 'session_stranded')
          return Response.json({ error: 'This session belongs to an incompatible Eve version. Run npm run connect for a new session.' }, { status: 409 });
        await live.body?.cancel();
        if (!live.ok) return unavailable();
      }
      await bindings.observeTerminal(destination, sessionId ? 'resumed' : 'created');
      return Response.json({ id: target.id, context: lastContext(view) });
    }),
  ],
});

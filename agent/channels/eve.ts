import { eveChannel } from 'eve/channels/eve';
import { localDev, withAuthChallenges } from 'eve/channels/auth';
import { delivery } from 'eve/events';
import { localAuthentication, localUsername } from '../lib/local-auth';
import { runtimeNotifications } from '../../notifications/destination.mjs';
import { terminalBindings } from '../../scheduling/runtime.mjs';

// Authentication grants access. The launcher marker only identifies the interactive client.
export default eveChannel({
  auth: [localDev(), withAuthChallenges(async (request: Request) => {
    const authenticated = await localAuthentication(request);
    if (!authenticated) return null;
    const terminal = request.headers.get('x-jobber-terminal') === 'interactive' && runtimeNotifications().terminalOwner;
    return { ...authenticated, allowAgentInfo: true,
      attributes: terminal ? { ...authenticated.attributes, terminal: 'interactive' } : authenticated.attributes };
  }, [{ scheme: 'Basic', parameters: { realm: 'eve', charset: 'UTF-8' } }])],
  events: {
    async 'delivery.consumed'({ data }, { session, view }) {
      // /new creates its own ID on first input. Observe only the authenticated
      // owner's message, never a scheduled task, child, hook or literal reply.
      const caller = session.auth.current;
      if (caller?.attributes.terminal !== 'interactive' || caller.authenticator !== 'http-basic'
        || caller.principalType !== 'user' || caller.principalId !== localUsername
        || session.parent || session.schedule || session.auth.steeredBy?.length) return;
      const row = delivery(view, data.deliveryId);
      if (!row?.parts || row.reply || row.principal?.id !== caller.principalId || row.principal.type !== caller.principalType
        || !row.source || !('channel' in row.source) || row.source.channel !== 'channel:eve'
        || row.source.scheduleId !== undefined || row.source.hook !== undefined) return;
      await (await terminalBindings()).observeTerminal({ kind: 'terminal', ownerId: localUsername, sessionId: session.id }, 'owner_message');
    },
    async 'session.ended'(_, { session }) {
      if (process.env.JOBBER_SCHEDULER_DATABASE_URL && !session.parent && !session.schedule)
        await (await terminalBindings()).endTerminal(session.id);
    },
  },
});

import { defineChannel, POST } from 'eve/channels';
import { routeAuth } from 'eve/channels/auth';
import { localAuthentication } from '../lib/local-auth';

// Exercise Session.reply, the server-side path for literal outbound text.
export default defineChannel({
  routes: [
    POST('/eve/v1/probe/literal', async (request, { attachSession }) => {
      const result = await routeAuth(request, localAuthentication);
      if (result instanceof Response) return result;
      const { attributes, authenticator, principalId, principalType } = result;
      const auth = { attributes, authenticator, principalId, principalType };
      const { sessionId, text } = await request.json();
      const sent = await attachSession(sessionId).reply(text, { auth });
      return Response.json(await sent.result({ signal: AbortSignal.timeout(12000) }));
    }),
  ],
});

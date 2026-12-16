import { defaultEveAuth, eveChannel } from 'eve/channels/eve';
import { localAuthentication } from '../lib/local-auth';

// Supply preceding context through the same public channel option as a follow-up.
export default eveChannel({
  auth: localAuthentication,
  onMessage(ctx) {
    return { auth: defaultEveAuth(ctx), context: ['Which updates should I send you?'] };
  },
});

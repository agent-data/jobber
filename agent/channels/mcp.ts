import { mcpChannel } from 'eve/channels/mcp';
import { withAuthChallenges } from 'eve/channels/auth';
import { localAuthentication } from '../lib/local-auth';

// This channel uses the launcher's existing credential and stable local owner.
export default mcpChannel({ auth: withAuthChallenges(localAuthentication, [
  { scheme: 'Basic', parameters: { realm: 'eve', charset: 'UTF-8' } },
]) });

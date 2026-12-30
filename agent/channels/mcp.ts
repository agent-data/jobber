import { mcpChannel } from 'eve/channels/mcp';
import { trustedCaller } from '../lib/local-auth';

export default mcpChannel({
  auth: trustedCaller,
  instructions: 'Jobber helps with your job search. Ask it to find openings, compare roles and follow up on past searches.',
});

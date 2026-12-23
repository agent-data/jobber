import { mcpChannel } from 'eve/channels/mcp';
import { trustedCaller } from '../lib/local-auth';

export default mcpChannel({ auth: trustedCaller });

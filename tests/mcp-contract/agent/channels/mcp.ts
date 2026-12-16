import { mcpChannel } from 'eve/channels/mcp';
import { httpBasic } from 'eve/channels/auth';
const password = process.env.MCP_CHECK_PASSWORD;
if (!password) throw new Error('MCP_CHECK_PASSWORD is required.');
export default mcpChannel({ auth: httpBasic({ username: 'jobber-local', password }) });

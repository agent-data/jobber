import { mcpChannel } from 'eve/channels/mcp';
import { httpBasic } from 'eve/channels/auth';

const password = process.env.NOTIFICATION_CHECK_PASSWORD;
if (!password) throw new Error('NOTIFICATION_CHECK_PASSWORD is required.');
export default mcpChannel({
  agent: false,
  tools: true,
  auth: httpBasic({ username: 'notification-check', password }),
});

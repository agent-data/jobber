import { join, resolve } from 'node:path';
import { notificationDestination } from './destination.mjs';

/** A session-scoped native MCP configuration. Never register this receiver globally. */
export function claudeChannelConfiguration({ appRoot, home, destination, node }) {
  const selected = notificationDestination(destination);
  if (selected?.kind !== 'claude') throw new Error('Select the Claude notification destination before preparing its channel.');
  return { mcpServers: { 'jobber-updates': {
    type: 'stdio', command: node,
    args: [join(resolve(appRoot), 'scripts', 'claude-channel.mjs'), '--home', resolve(home),
      '--session-id', selected.sessionId, '--config-directory', selected.configDirectory,
      ...(selected.connectionId ? ['--connection', selected.connectionId] : [])],
  } } };
}

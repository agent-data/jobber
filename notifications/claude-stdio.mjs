import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createClaudeChannel } from './claude.mjs';

/** Own this subprocess's MCP connection, native worker and supplied storage lifetime. */
export async function serveClaudeChannel({ store, destination, event }) {
  const channel = createClaudeChannel({ store, destination, event });
  const done = Promise.withResolvers();
  const stop = () => done.resolve();
  const fail = error => done.reject(error);
  process.stdin.once('end', stop);
  process.stdout.once('error', fail);
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  channel.server.onclose = stop;
  channel.server.onerror = fail;
  const errors = [];
  // Attach both rejection handlers before startup can emit an error.
  const initialized = Promise.race([channel.ready, done.promise]);
  try {
    await store.boss.start();
    await channel.server.connect(new StdioServerTransport());
    await initialized;
    await done.promise;
  } catch (error) { errors.push(error); }
  finally {
    try { await channel.close(); } catch (error) { errors.push(error); }
    try { await store.close(); } catch (error) { errors.push(error); }
    process.stdin.off('end', stop);
    process.stdout.off('error', fail);
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
  if (errors.length === 1) throw errors[0];
  if (errors.length) throw new AggregateError(errors, 'Claude channel operation or cleanup failed.');
  event('notification.channel_closed', { pid: process.pid });
}

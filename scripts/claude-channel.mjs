import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { serveClaudeChannel } from '../notifications/claude-stdio.mjs';
import { configuredDestinations, notificationDestination, sameRecipient } from '../notifications/destination.mjs';
import { createStorage, schedulerDatabaseUri } from '../scheduling/runtime.mjs';
import { databaseOperation } from './postgres.mjs';

const { values } = parseArgs({ options: {
  connection: { type: 'string' }, home: { type: 'string' }, 'session-id': { type: 'string' }, 'config-directory': { type: 'string' },
} });
for (const name of ['home', 'session-id', 'config-directory'])
  if (!values[name]) throw new Error(`--${name} is required. Use Jobber's prepared session-scoped channel configuration.`);
const home = resolve(values.home);
const destination = notificationDestination({ ...(values.connection ? { connectionId: values.connection } : {}),
  kind: 'claude', sessionId: values['session-id'], configDirectory: values['config-directory'] });
const claudeDirectory = resolve(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'));
if (claudeDirectory !== resolve(destination.configDirectory))
  throw new Error('Claude is using another configuration directory. Launch the prepared command for the selected owner.');
const runtime = JSON.parse(readFileSync(join(home, 'runtime.json'), 'utf8'));
if (runtime.state !== 'ready' || !runtime.postgres?.configuration || !configuredDestinations(runtime.notifications).some(item => sameRecipient(item, destination)))
  throw new Error('The recorded Jobber runtime does not select this Claude destination. Check Jobber status and the selected build before reconnecting.');
// Native info only. The Claude subprocess never starts, stops or migrates PostgreSQL.
const { uri } = databaseOperation(runtime.postgres.configuration, 'connection');
const store = createStorage(schedulerDatabaseUri(uri), {
  applicationName: 'jobber-claude-channel', schedule: false, supervise: false, migrate: false,
});
const event = (kind, details) => console.error(JSON.stringify({ at: new Date().toISOString(), event: kind, ...details }));
await serveClaudeChannel({ store, destination, event });

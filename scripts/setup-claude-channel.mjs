import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { claudeChannelConfiguration } from '../notifications/claude-configuration.mjs';

// Prepare only. No Claude process, global registration, runtime restart or message.
if (process.env.JOBBER_HOME === '') throw new Error('JOBBER_HOME must name a directory.');
const home = resolve(process.env.JOBBER_HOME ?? join(homedir(), '.jobber'));
const config = JSON.parse(readFileSync(join(home, 'config.json'), 'utf8'));
const destination = config.notifications?.destination;
const entry = claudeChannelConfiguration({
  appRoot: fileURLToPath(new URL('../', import.meta.url)), home, destination, node: process.execPath,
});
const path = join(home, 'claude-channel.json');
if (existsSync(path)) {
  if (!isDeepStrictEqual(JSON.parse(readFileSync(path, 'utf8')), entry))
    throw new Error(`The existing ${path} selects different channel settings. Preserve and review it before replacement.`);
} else writeFileSync(path, JSON.stringify(entry, null, 2)+'\n', { flag: 'wx', mode: 0o600 });
const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";
console.log(`Prepared ${path}. This has not connected Claude or changed Jobber.\n` +
  'After the selected Jobber build is running, resume the intended Claude conversation interactively:\n' +
  `CLAUDE_CONFIG_DIR=${quote(destination.configDirectory)} claude --resume ${quote(destination.sessionId)} --mcp-config ${quote(path)} --dangerously-load-development-channels server:jobber-updates\n` +
  'Use this channel configuration only with that selected conversation. Read skills/jobber-setup/references/claude-notifications.md before launch.');

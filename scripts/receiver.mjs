import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { claudeChannelConfiguration } from '../notifications/claude-configuration.mjs';
import { parseArgs } from 'node:util';
import { configuredDestinations, destinationReference, notificationSettings } from '../notifications/destination.mjs';

// Existing commands keep their names. Additional commands address one exact
// receiver so a new selection cannot quietly replace a host's saved command.
export function receiver(home, kind) {
  const { values } = parseArgs({ options: { destination: { type: 'string' } } });
  const settings = notificationSettings(JSON.parse(readFileSync(join(home, 'config.json'), 'utf8')).notifications);
  const target = values.destination === undefined ? settings.destination
    : configuredDestinations(settings).find(item => destinationReference(item) === values.destination);
  if (target?.kind !== kind)
    throw new Error(`Select one ${kind} receiver with --destination and its reference from setup --json.`);
  return receiverFile(home, settings, target);
}

// Preparation and removal must agree on the exact private launch command.
// Never infer client registration or read a host profile from this file.
function receiverFile(home, settings, destination) {
  const claude = destination.kind === 'claude';
  const name = claude ? 'claude-channel' : 'mcp-events';
  const suffix = destination === settings.destination ? '' : '-' + destinationReference(destination).slice('destination:'.length);
  const entry = claude ? claudeChannelConfiguration({
    appRoot: resolve(import.meta.dirname, '..'), home, destination, node: process.execPath,
  }) : { command: process.execPath, args: [join(import.meta.dirname, 'events.mjs'),
    '--home', home, '--destination-id', destination.destinationId,
    ...(destination.connectionId ? ['--connection', destination.connectionId] : [])] };
  return { destination, path: join(home, name + suffix + '.json'), entry };
}

export function receiverFiles(home, settings) {
  return new Map(configuredDestinations(settings)
    .filter(({ kind }) => kind === 'claude' || kind === 'mcp-events')
    .map(target => {
      const { path, entry } = receiverFile(home, settings, target);
      return [path, JSON.stringify(entry, null, 2) + '\n'];
    }));
}

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { configuredDestinations, destinationReference, notificationSettings } from '../notifications/destination.mjs';

// Existing commands keep their names. Additional commands address one exact
// receiver so a new selection cannot quietly replace a host's saved command.
export function receiver(home, kind, name) {
  const { values } = parseArgs({ options: { destination: { type: 'string' } } });
  const settings = notificationSettings(JSON.parse(readFileSync(join(home, 'config.json'), 'utf8')).notifications);
  const target = values.destination === undefined ? settings.destination
    : configuredDestinations(settings).find(item => destinationReference(item) === values.destination);
  if (target?.kind !== kind)
    throw new Error(`Select one ${kind} receiver with --destination and its reference from setup --json.`);
  const suffix = target === settings.destination ? '' : '-' + destinationReference(target).slice('destination:'.length);
  return { destination: target, path: join(home, name + suffix + '.json') };
}

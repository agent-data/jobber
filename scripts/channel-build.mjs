import { lstatSync, readFileSync, readdirSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { channelRegistration, managedPhoneRegistration } from './channel-registrations.mjs';

function declaration({ channel, registration }) {
  const factory = channel === 'telegram' ? 'jobberTelegram' : 'jobberLinq';
  return "import { " + factory + " } from '../lib/" + channel + "-channel';\nexport default " + factory + "('" + registration + "');\n";
}

function declarations(connections) {
  const selected = new Map();
  for (const item of connections) {
    if (!item.registration || !['telegram', 'linq'].includes(item.channel)) continue;
    const { name } = channelRegistration(item);
    const file = name + '.ts';
    if (selected.has(file)) throw new Error('Duplicate channel registration. Repair the affected connections.');
    selected.set(file, declaration(item));
  }
  return selected;
}

function matches(path, source) {
  return lstatSync(path, { throwIfNoEntry: false })?.isFile() && readFileSync(path, 'utf8') === source;
}

// Review already installed files without invoking the writer or creating its lock.
// A saved registration identifies a path, never the contents of an edited file.
export function generatedChannels(root, connections) {
  const directory = join(root, 'agent', 'channels');
  const verified = [];
  try {
    const expected = declarations(connections);
    if (expected.size && realpathSync(directory) === directory) {
      for (const [file, source] of expected) {
        const path = join(directory, file);
        if (matches(path, source)) verified.push(path);
      }
    }
  } catch { return []; } // Keep an ambiguous registration or unreadable path.
  return verified;
}

// Eve discovers one default export per file. Reconcile only our exact
// declarations, without modifying user channels or disabling extensions.
// https://eve.dev/docs/channels#where-channels-live
export function buildChannels(root, connections, build) {
  const directory = join(root, 'agent', 'channels');
  const lock = join(root, '.jobber-build', 'channels.lock');
  const selected = declarations(connections);
  const added = new Map(), removed = new Map();
  // Exclusive creation between concurrent builds. A crash leaves the lock for inspection.
  // https://nodejs.org/api/fs.html#file-system-flags
  writeFileSync(lock, String(process.pid), { flag: 'wx', mode: 0o600 });
  try {
    for (const file of readdirSync(directory)) {
      const managed = file.endsWith('.ts') && managedPhoneRegistration(file.slice(0, -3));
      if (!managed) continue;
      const path = join(directory, file);
      const source = declaration(managed);
      if (!matches(path, source))
        throw new Error('Preserved edits in ' + path + '. Move the edited channel outside Jobber’s managed filenames before building.');
      if (!selected.has(file)) {
        unlinkSync(path);
        removed.set(path, source);
      } else selected.delete(file);
    }
    for (const [file, source] of selected) {
      const path = join(directory, file);
      writeFileSync(path, source, { flag: 'wx' });
      added.set(path, source);
    }
    return build();
  } catch (error) {
    for (const [path, source] of added)
      if (matches(path, source)) unlinkSync(path);
    for (const [path, source] of removed) writeFileSync(path, source, { flag: 'wx' });
    throw error;
  } finally { unlinkSync(lock); }
}

export function verifyChannels(catalog, connections) {
  for (const item of connections) {
    if (!item.registration || !['telegram', 'linq'].includes(item.channel)) continue;
    const { name, route } = channelRegistration(item);
    for (const method of item.channel === 'telegram' ? ['POST'] : ['GET', 'POST']) {
      const matches = catalog.channels.filter(entry => entry.method === method && entry.urlPath === route);
      if (matches.length !== 1 || matches[0].name !== name)
        throw new Error('Eve did not uniquely register ' + item.id + '. Check channel names and routes.');
    }
  }
}

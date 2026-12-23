import { lstatSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { channelRegistration } from './channel-registrations.mjs';

const managed = /^(telegram|linq)-jobber-([a-f0-9]{32})\.ts$/;
function declaration({ channel, registration }) {
  const factory = channel === 'telegram' ? 'jobberTelegram' : 'jobberLinq';
  return "import { " + factory + " } from '../lib/" + channel + "-channel';\nexport default " + factory + "('" + registration + "');\n";
}

// Eve discovers one default export per file. Reconcile only our exact
// declarations, without modifying user channels or disabling extensions.
// https://eve.dev/docs/channels#where-channels-live
export function buildChannels(root, connections, build) {
  const directory = join(root, 'agent', 'channels');
  const lock = join(root, '.jobber-build', 'channels.lock');
  const selected = new Map();
  for (const item of connections) {
    if (!item.registration || !['telegram', 'linq'].includes(item.channel)) continue;
    const { name } = channelRegistration(item);
    const file = name + '.ts';
    if (selected.has(file)) throw new Error('Duplicate channel registration. Repair the affected connections.');
    selected.set(file, declaration(item));
  }
  const added = new Map(), removed = new Map();
  // Exclusive creation between concurrent builds. A crash leaves the lock for inspection.
  // https://nodejs.org/api/fs.html#file-system-flags
  writeFileSync(lock, String(process.pid), { flag: 'wx', mode: 0o600 });
  try {
    for (const file of readdirSync(directory)) {
      const match = file.match(managed);
      if (!match) continue;
      const path = join(directory, file);
      const source = declaration({ channel: match[1], registration: match[2] });
      if (!lstatSync(path).isFile() || readFileSync(path, 'utf8') !== source)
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
      if (lstatSync(path, { throwIfNoEntry: false })?.isFile() && readFileSync(path, 'utf8') === source) unlinkSync(path);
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

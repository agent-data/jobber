// The manager starts an absolute executable. Check both directories before
// settings, locks, logs or subprocesses can create anything on another drive.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { checkPrivate } from '../models/private-files.mjs';

const app = resolve(import.meta.dirname, '..');
const [home, homeId, appId] = process.argv.slice(2);
if (!home || !isAbsolute(home) || !existsSync(join(home, 'config.json')) ||
    String(statSync(home, { bigint: true }).ino) !== homeId || String(statSync(app, { bigint: true }).ino) !== appId)
  throw new Error('Jobber installation is missing or changed. Mount the original drive and reopen setup.');
checkPrivate(home, true);
checkPrivate(join(home, 'config.json'));
if (!JSON.parse(readFileSync(join(home, 'config.json'), 'utf8')).login) process.exit(0);
process.chdir(app);
process.env.JOBBER_HOME = home;
process.env.PATH = [dirname(process.execPath), join(home, 'bin'), join(process.env.HOME, '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', process.env.PATH].join(':');
const { serve } = await import('./runtime.mjs');
await serve(app);

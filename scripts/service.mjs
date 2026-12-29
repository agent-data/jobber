// The manager starts an absolute executable. Check both directories before
// settings, locks, logs or subprocesses can create anything on another drive.
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { installationIdentity } from './login.mjs';
import { checkPrivate } from '../models/private-files.mjs';

const app = resolve(import.meta.dirname, '..');
const [home, mode, identity] = process.argv.slice(2);
if (!home || !isAbsolute(home) || !existsSync(join(home, 'config.json')) ||
    installationIdentity(home, mode === 'launcher')[1] !== identity)
  throw new Error('Jobber installation is missing or changed. Mount the original drive and reopen setup.');
checkPrivate(home, true);
checkPrivate(join(home, 'config.json'));
if (!JSON.parse(readFileSync(join(home, 'config.json'), 'utf8')).login) process.exit(0);
process.chdir(app);
process.env.JOBBER_HOME = home;
const selected = join(home, 'installation-tools');
const paths = existsSync(selected) ? readFileSync(selected, 'utf8').split('\n').filter(isAbsolute) : [];
process.env.PATH = [dirname(process.execPath), ...paths, join(home, 'bin'), join(homedir(), '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', process.env.PATH].join(':');
const { serve } = await import('./runtime.mjs');
await serve(app);

// The manager starts an absolute executable. Check both directories before
// settings, locks, logs or subprocesses can create anything on another drive.
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { installationIdentity } from './login.mjs';
import { checkPrivate } from '../models/private-files.mjs';

const app = resolve(import.meta.dirname, '..');
const [home, mode, identity] = process.argv.slice(2);
async function prepare() {
  if (!home || !isAbsolute(home) || !existsSync(join(home, 'config.json')) ||
      !['launcher', 'checkout'].includes(mode) || installationIdentity(home, mode)[1] !== identity)
    throw new Error('Cannot verify this installation.');
  checkPrivate(home, true);
  checkPrivate(join(home, 'config.json'));
  if (JSON.parse(readFileSync(join(home, 'config.json'), 'utf8')).login !== true) return;
  process.chdir(app);
  process.env.JOBBER_HOME = home;
  const selected = join(home, 'installation-tools');
  checkPrivate(selected);
  const paths = existsSync(selected) ? readFileSync(selected, 'utf8').split('\n').filter(isAbsolute) : [];
  process.env.PATH = [dirname(process.execPath), ...paths, join(home, 'bin'), join(homedir(), '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', process.env.PATH].join(':');
  return (await import('./runtime.mjs')).serve;
}

// A missing volume or invalid private file needs the owner. Do not ask the
// OS to retry it as a crash, or echo parser diagnostics containing input.
const serve = await prepare().catch(() => {
  console.error('Cannot verify the installation or private settings. Mount the original drive and reopen setup.');
});
if (serve) await serve(app);

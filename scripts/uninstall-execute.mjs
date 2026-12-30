// See docs/storage.md#removing-jobber for reservation order and retention.
import { rmSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { lockSettings, replacePrivate } from '../models/private-files.mjs';
import { lockActivation } from './activation.mjs';
import { identity, inspect } from './generated-files.mjs';
import { stopForRemoval } from './runtime.mjs';
import { command } from './setup-commands.mjs';
import { recheckRemoval } from './uninstall-plan.mjs';

function retain({ app, home, record, remove }) {
  const download = remove.some(item => item.path === app);
  const location = download ? 'download ' + identity(inspect(dirname(app))) : 'checkout ' + identity(inspect(app));
  const entry = remove.some(item => item.path === join(dirname(dirname(record)), '.local/bin/jobber')) ? 'add' : 'skip';
  const retained = [app, home, 'retained-' + entry, location, identity(inspect(home)), ''].join('\n');
  console.error('Removing the reviewed software. If interrupted, check the manual cleanup guide before reinstalling.');
  let path = record;
  try {
    for (const item of remove) {
      path = item.path;
      const file = inspect(path);
      if (identity(file) !== item.identity || realpathSync(dirname(path)) !== dirname(path))
        throw new Error('The destination changed.');
      rmSync(path, { recursive: file.isDirectory() });
    }
    path = record;
    replacePrivate(record, retained);
    console.error('✓ Jobber removed. Saved data remains at ' + home);
    console.error('Reinstall with the same command. Saved tasks and connections can resume after you approve startup.');
  } catch {
    console.error('× Removal interrupted at ' + path + '\nInspect ' + app + ' and ' + home +
      ' before manual cleanup. Preserve your saved data.');
    process.exitCode = 1;
  }
}

// Review and confirmation take no reservation. Activate once, then let the
// foreground finish its own shutdown before locking out another runtime.
export async function executeRemoval(plan) {
  let release, shutdown, unlock;
  let issue = 'Check for another setup or startup and review the selected files again.';
  try {
    release = lockActivation();
    const current = await recheckRemoval(plan);
    issue = 'Could not verify shutdown. Check the service logs and PostgreSQL.\nSome services may still be running or restart at login.';
    shutdown = await stopForRemoval(current);
    console.error('✓ Jobber stopped');
    issue = 'Could not verify login removal. Jobber may restart at login. Check your user service manager.';
    if (current.login.installed) {
      current.login.remove();
      console.error('✓ Startup at login disabled');
    }
    if (shutdown.remotePending) {
      issue = "Couldn’t verify iMessage disconnection. Check your internet connection and original Linq key.";
      throw new Error(issue);
    }
    issue = 'The installation may have changed. Wait for any other update to finish and review the files again.';
    unlock = lockSettings(plan.home);
    const reviewed = await recheckRemoval(plan, { stopped: true });
    retain(reviewed);
  } catch {
    console.error('× ' + issue + '\nKept the installation and data. Check ' + command('status') + ' and retry with\n' + command('uninstall'));
    process.exitCode = 1;
  } finally {
    unlock?.();
    shutdown?.release();
    release?.();
  }
}

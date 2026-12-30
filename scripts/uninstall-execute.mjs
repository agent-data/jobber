// See docs/storage.md#removing-jobber for reservation order and retention.
import { rmSync, realpathSync, rmdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { LoginRemovalIssue, locationIdentity } from './login.mjs';
import { lockSettings, replacePrivate } from '../models/private-files.mjs';
import { lockActivation } from './activation.mjs';
import { identity, inspect } from './generated-files.mjs';
import { ShutdownIssue, stopForRemoval } from './runtime.mjs';
import { command } from './setup-commands.mjs';
import { recheckRemoval, reserveApplication, UninstallInputIssue } from './uninstall-plan.mjs';

function retainedRecord({ app, home, remove, launcher, copy }) {
  const volumes = new Map();
  function location(path) {
    const [uuid, inode] = locationIdentity(path, volumes);
    return uuid ? uuid + ':' + inode : identity(inspect(path));
  }
  const download = remove.some(item => item.path === app);
  const source = download ? 'download ' + location(dirname(app)) : 'checkout ' + location(app);
  const entry = remove.some(item => item.path === launcher) ? 'add' : 'skip';
  const revision = /^(?:downloaded|checkout) ([a-f0-9]{40})(?: |$)/.exec(copy)?.[1] ?? '-';
  return [app, home, 'retained-' + entry, source, location(home), revision, ''].join('\n');
}

function removeEntry(item) {
  const { path, changed } = item;
  const file = inspect(path);
  if (identity(file) !== item.identity || realpathSync(dirname(path)) !== dirname(path) ||
      changed !== undefined && file.ctimeNs !== changed)
    throw new Error('The destination changed.');
  rmSync(path, { recursive: file.isDirectory() });
}

// Leave the data-free SQLite companions alone. An already-open launcher
// could otherwise acquire a different lock after we unlink its database.
function removeReviewed(plan, retireDownload) {
  const { app, home, record, roots, remove, full } = plan;
  const retained = full ? undefined : retainedRecord(plan);
  console.error('Removing the reviewed files…');
  console.error('If interrupted, see “Uninstall Jobber” in the project README for manual cleanup before reinstalling.');
  let path = record;
  try {
    for (const item of remove) {
      path = item.path;
      if (path === app) retireDownload(item.children);
      else removeEntry(item);
    }
    path = record;
    if (identity(inspect(record)) !== roots[2] || realpathSync(record) !== record)
      throw new Error('Another installation was selected.');
    if (full) {
      rmSync(record);
      console.error('✓ Removed the reviewed software and local data. Everything listed under Keep remains.');
      return;
    }
    replacePrivate(record, retained);
    console.error('✓ Jobber removed. Saved data remains at ' + home);
    console.error('Reinstall with the same command. Saved tasks and connections can resume after you approve startup.');
  } catch {
    console.error('× Removal interrupted at ' + path + '\nInspect ' + app + ' and ' + home +
      ' before manual cleanup.' + (full ? ' Some private files may remain.' : ' Preserve your saved data.'));
    process.exitCode = 1;
  }
}

// Review and confirmation take no reservation. Activate once, then let the
// foreground finish its own shutdown before locking out another runtime.
export async function executeRemoval(plan) {
  let release, shutdown, unlock, reservation, current;
  // Recursive deletion of the whole checkout could unlink its writer
  // early. Release it last, then remove only an empty directory. A new
  // file or another writer must survive and interrupt removal.
  function retireDownload(children) {
    for (const child of children) {
      if (!reservation.held()) throw new Error('Application reservation changed.');
      removeEntry(child);
    }
    if (!reservation.held()) throw new Error('Application reservation changed.');
    const last = reservation;
    reservation = undefined;
    last.release();
    rmdirSync(plan.app);
  }
  let issue = 'Check for another setup or startup and review the selected files again.';
  try {
    release = lockActivation();
    current = await recheckRemoval(plan);
    issue = 'Could not verify shutdown. Check the private service logs.';
    if (!current.login.installed) issue += '\nManual startup. No startup at login recorded.';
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
    reservation = reserveApplication(plan);
    const reviewed = await recheckRemoval(plan, { stopped: true, reservation });
    if (plan.logout) {
      issue = 'Could not verify local Hindsight sign-out. Check the login privately before retrying.';
      const { signOutMemory } = await import('./setup-memory.mjs');
      console.error('Signing Hindsight out of ChatGPT on this computer…');
      signOutMemory(reviewed.signOut);
      console.error('✓ Signed Hindsight out locally. Remote access is unchanged.');
    }
    removeReviewed(reviewed, retireDownload);
  } catch (error) {
    if (error instanceof ShutdownIssue || error instanceof LoginRemovalIssue || error instanceof UninstallInputIssue)
      issue = error.message;
    if (current?.login.installed && !shutdown) issue += '\nJobber may restart at login.';
    console.error('× ' + issue + '\nKept the installation and data. Check ' + command('status') + ' and retry with\n' + command('uninstall', plan.full ? '--full' : ''));
    process.exitCode = 1;
  } finally {
    try { reservation?.release(); }
    catch {
      console.error('× Could not release the application lock. Check ' + plan.app + ' before another setup.');
      process.exitCode = 1;
    }
    unlock?.();
    shutdown?.release();
    release?.();
  }
}

// Reviewed by the owner before acquiring any reservation. See docs/storage.md.
import { lockActivation } from './activation.mjs';
import { stopForRemoval } from './runtime.mjs';
import { command } from './setup-commands.mjs';
import { recheckRemoval } from './uninstall-plan.mjs';

export async function executeRemoval(plan) {
  let release, shutdown;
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
    issue = 'File removal is unavailable.';
    throw new Error(issue);
  } catch {
    console.error('× ' + issue + '\nNo files removed. Check ' + command('status') + ' and retry with\n' + command('uninstall'));
    process.exitCode = 1;
  } finally {
    shutdown?.release();
    release?.();
  }
}

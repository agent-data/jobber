import { parseArgs } from 'node:util';
import { command } from './setup-commands.mjs';

const logout = 'Sign Hindsight out of ChatGPT on this computer';
const reminder = 'If you connected an assistant such as Claude Code or Codex, ask it to remove the Jobber MCP server.';
const effect = 'Other local copies using this login will need to sign in again.';

function review(plan) {
  const paths = items => items.map(({ path, label }) => label + '   ' + path);
  return [plan.full ? 'Remove Jobber and its data' : 'Keep my data',
    'Application   ' + plan.app, 'Personal data   ' + plan.home,
    '\n── Stop ──', ...plan.stop, '\n── Delete permanently ──', ...paths(plan.remove),
    ...(plan.full ? ['Installation record   ' + plan.record] : []),
    '\n── Keep ──', ...paths(plan.keep),
    'Empty coordination files can remain in the private home.',
    'Shared tools, external memory, assistant registrations and copied credentials.',
    'Other accounts, Codex and Eve sign-ins and owner-managed webhooks.',
    ...(plan.signOutIssue ? [plan.signOutIssue] : []),
    ...(plan.signOut ? ['\n── Local sign-out ──', plan.logout ? '✓ ' + logout : '□ ' + logout + ' (off by default)', effect] : []),
    plan.full ? reminder
      : 'Saved tasks and connections can resume after you reinstall and approve startup.',
  ].join('\n');
}

export async function uninstall(args) {
  let planner;
  try {
    const flag = { type: 'boolean', default: false };
    const { values } = parseArgs({ args, options: { full: flag, 'dry-run': flag, help: { ...flag, short: 'h' } } });
    if (values.help) {
      console.log(command('uninstall') + ' [--full] [--dry-run]\nReview uninstall. Keep your data by default.\n  --full      Also remove verified local data.\n              Check exclusions and confirm separately.\n  --dry-run   Preview only. No changes.');
      return;
    }
    const dry = values['dry-run'];
    if (!dry && (!process.stdin.isTTY || !process.stderr.isTTY)) {
      console.error('Use a private terminal or preview with ' + command('uninstall', '--dry-run') + '.');
      process.exitCode = 1;
      return;
    }
    let full = values.full;
    const cancel = () => console.error('Uninstall cancelled. Nothing changed.');
    if (!full && !dry) {
      const { choiceList } = await import('./choice-list.mjs');
      const selected = await choiceList('Uninstall Jobber', [
        ['keep', 'Keep my data', 'Remove Jobber. Keep settings, memories, chats and tasks.'],
        ['full', 'Remove Jobber and its data', 'Start fresh next time.'],
      ], { initial: 'keep', confirm: () => 'Review   Esc Cancel' });
      if (typeof selected !== 'string') return cancel();
      full = selected === 'full';
    }
    if (!dry) console.error('Checking installation…');
    planner = await import('./uninstall-plan.mjs');
    const plan = await planner.removalPlan({ full });
    if (dry) {
      console.log(review(plan));
      return;
    }
    if (plan.signOut) {
      const { isCancel, multiselect } = await import('@clack/prompts');
      const selected = await multiselect({ message: effect, output: process.stderr, required: false,
        initialValues: [], options: [{ value: 'logout', label: logout }] });
      if (isCancel(selected)) return cancel();
      plan.logout = selected.includes('logout');
    }
    console.error(review(plan));
    const { approve, say, section } = await import('./setup-prompts.mjs');
    section(plan.full ? 'Remove Jobber and its data' : 'Remove Jobber and keep my data');
    if (plan.logout) say('✓ ' + logout);
    say('Only items under “Delete permanently” will be deleted.');
    if (await approve('Delete these files permanently? [y/N]') !== true) return cancel();
    const { executeRemoval } = await import('./uninstall-execute.mjs');
    await executeRemoval(plan);
    if (plan.full && !process.exitCode) console.error(reminder);
  } catch (error) {
    if (planner && error instanceof planner.UninstallInputIssue) console.error(error.message);
    else console.error('Check the selected installation and private file permissions. Run ' + command('uninstall', '--help') + '.');
    process.exitCode = 1;
  }
}

import { parseArgs } from 'node:util';
import { command } from './setup-commands.mjs';

function review(plan) {
  const paths = items => items.map(({ path, label }) => label + '   ' + path);
  return [plan.full ? 'Remove Jobber and its data' : 'Keep my data',
    'Application   ' + plan.app, 'Personal data   ' + plan.home,
    '\n── Stop ──', ...plan.stop, '\n── Delete permanently ──', ...paths(plan.remove),
    '\n── Keep ──', ...paths(plan.keep),
    'Shared tools, sign-ins, external memory and assistant settings.',
    plan.full ? 'If you connected an assistant such as Claude Code or Codex, ask it to remove the Jobber MCP server.'
      : 'Saved tasks and connections can resume after you reinstall and approve startup.',
  ].join('\n');
}

export async function uninstall(args) {
  try {
    const flag = { type: 'boolean', default: false };
    const { values } = parseArgs({ args, options: { full: flag, 'dry-run': flag, help: { ...flag, short: 'h' } } });
    if (values.help) {
      console.log(command('uninstall') + ' [--full] [--dry-run]\nReview uninstall. Keep your data by default.\n  --full      Also remove local Jobber data.\n  --dry-run   Preview only. No changes.');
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
    const { removalPlan } = await import('./uninstall-plan.mjs');
    const plan = await removalPlan({ full });
    if (dry) {
      console.log(review(plan));
      return;
    }
    console.error(review(plan));
    const { approve } = await import('./setup-prompts.mjs');
    if (await approve('Delete these files permanently? [y/N]') !== true) return cancel();
    if (plan.full) {
      console.error('Full removal is unavailable. Nothing changed.');
      process.exitCode = 1;
      return;
    }
    const { executeRemoval } = await import('./uninstall-execute.mjs');
    await executeRemoval(plan);
  } catch {
    console.error('Check the selected installation and private file permissions. Run ' + command('uninstall', '--help') + '.');
    process.exitCode = 1;
  }
}

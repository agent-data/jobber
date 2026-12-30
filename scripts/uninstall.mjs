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
    if (values['dry-run']) {
      const { removalPlan } = await import('./uninstall-plan.mjs');
      console.log(review(await removalPlan({ full: values.full })));
      return;
    }
    throw new Error('Use preview.');
  } catch {
    console.error('Check the selected installation and private file permissions. Run ' + command('uninstall', '--help') + '.');
    process.exitCode = 1;
  }
}

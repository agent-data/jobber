import { command, ownerCommand, reviewCommand, softwareCommand } from './setup-commands.mjs';
import { featureChoices, softwareOnly } from './setup-software.mjs';
import { parseArgs } from 'node:util';

// Settings-free, shared by the setup command, model controls and help.
// https://nodejs.org/api/util.html#utilparseargsconfig
const string = { type: 'string' };
const repeated = { ...string, multiple: true };
const flag = { type: 'boolean' };
export const modelOptions = { provider: string, model: string, reasoning: string, speed: string, 'context-window': string };
const setupOptions = { help: { ...flag, short: 'h' }, json: flag, ...modelOptions,
  channel: repeated, feature: repeated, 'software-only': flag, remove: repeated, repair: repeated, 'remove-destination': repeated,
  'withdraw-updates': repeated, 'restore-updates': repeated, 'telegram-poll': repeated, 'telegram-webhook': repeated, pair: string,
  memory: string, 'memory-url': string, 'memory-provider': string, 'memory-model': string, 'memory-login': flag, timezone: string,
  credential: string, stdin: flag, replace: flag, apply: flag, restart: string, login: string, install: flag, start: flag, 'accept-endpoints': flag };

const descriptions = {
  help: 'Show help (-h) before opening private settings.',
  json: 'Review without changes unless you request an action. Print one JSON result.',
  provider: 'Main connection ID. See docs/provider-connections.md.',
  speed: 'Gateway speed (standard or fast). Fast requests priority and can cost more.',
  model: 'Exact main model ID. Include the provider prefix for Gateway.',
  reasoning: 'Reasoning effort for this selection.',
  'context-window': 'Verified context limit in tokens for this selection.',
  channel: 'Add terminal, linq, telegram, mcp or a2a. Name additional accounts like mcp:work.',
  feature: 'Prepare software for ' + featureChoices.map(item => item.id).join(', ') + '.',
  'software-only': 'Open Linq software repair in a private terminal. With --json specify --feature and add --install only to approve downloads.',
  remove: 'Remove a saved connection by ID.',
  repair: 'Repeat setup for one retained connection ID.',
  'remove-destination': 'Withdraw a host receiver or turn off Linq updates by exact current chat reference.',
  'withdraw-updates': 'Turn off updates for a named Linq connection, keeping replies and the selected chat.',
  'restore-updates': 'Restore updates for a named Linq connection. Pending deliveries to that same chat can resume.',
  'telegram-poll': 'Use a dedicated polling bot for this Telegram connection ID.',
  'telegram-webhook': 'Keep an existing HTTPS webhook for this Telegram connection ID.',
  pair: 'After startup, pair one Telegram connection ID privately. Use this option alone.',
  memory: 'Required Hindsight service (managed or external).',
  'memory-url': 'Hindsight API URL without credentials.',
  'memory-model': 'Exact generation model for the managed Hindsight provider.',
  'memory-provider': 'Managed generation connection. See docs/provider-connections.md.',
  'memory-login': 'Check Hindsight ChatGPT sign-in and plan permission, then offer login. Use alone in a private terminal after preparation.',
  timezone: 'IANA time zone for scheduling.',
  credential: 'Save one named credential privately as plaintext in .env. Never pass its value as an argument.',
  stdin: 'Read --credential from private single-line redirected input.',
  replace: 'Approve replacing the named --credential.',
  apply: 'Save reviewed settings and credentials. May check Telegram or Linq accounts.',
  login: 'Choose yes or no for startup at login. Enabling takes effect on an approved start.',
  restart: 'With --apply, approve the exact reviewed restart of hindsight or jobber. Running work can be interrupted.',
  install: 'With --apply or --software-only, approve required software downloads and installation.',
  start: 'Build and start saved settings separately. Listeners, scheduled work and deliveries can resume and cost money.',
  'accept-endpoints': 'Approve reviewed custom destinations for this apply or start only.',
};

const helpCommand = command('setup', '--help', true);

function showHelp(json) {
  const examples = [command('setup'), command('setup', '--software-only'), reviewCommand, reviewCommand + ' --channel terminal --channel mcp:work',
    softwareCommand(['linq-contacts'])];
  const notes = [
    'Use the wizard in your own terminal or add choices to the JSON review. Repeat ordinary choices with --apply to save.',
    'For a private check, --software-only leaves settings and running services alone. Preparing software grants no access.',
    'Resume with the same checkout and JOBBER_HOME. Choose an app by name in the wizard to connect it.',
    '--channel saves a choice with --apply. It does not register an assistant or install a skill.',
    'To skip extras on a pending checklist, include --channel terminal with --apply.',
    'Verify a reply and an update separately in each intended chat.',
    'For a contributor build, --provider and --model alone save config.json and create missing .env and notification-preferences.md files. Use external or prepared memory.',
  ];
  const options = Object.fromEntries(Object.entries(setupOptions).map(([name, spec]) =>
    ['--' + name, (spec.type === 'string' ? 'VALUE  ' : '') + descriptions[name] + (spec.multiple ? ' Repeat as needed.' : '')]));
  if (json) console.log(JSON.stringify({ status: 'help', examples, notes, options }));
  else console.log(['Set up Jobber', ...examples, '', ...notes, '', ...Object.entries(options).map(pair => pair.join('  '))].join('\n'));
}

function action(values) {
  const keys = Object.keys(values);
  const only = (...allowed) => keys.every(name => allowed.includes(name));
  // Clack writes the prompts to stderr. Requiring stdout instead can hide a
  // password prompt while still reading input. https://nodejs.org/api/tty.html
  const terminal = process.stdin.isTTY && process.stderr.isTTY;
  if (values['software-only'] && only('software-only') && terminal) return 'software-picker';
  if (!keys.length) {
    if (!terminal) throw new Error('Setup needs a terminal for input and prompts. To review without saving, run');
    return 'wizard';
  }
  if (values['memory-login']) {
    if (!terminal || !only('memory-login'))
      throw new Error(`Use ${command('setup', '--memory-login')} alone in your private terminal.`);
    return 'memory-login';
  }
  if (values.pair !== undefined) {
    if (!values.pair || !terminal || !only('pair'))
      throw new Error('Use --pair with the connection ID alone in your private terminal after starting Jobber.');
    return 'pair';
  }
  if (values.credential !== undefined || values.replace || values.stdin) {
    if (!values.credential || !only('credential', 'replace', 'stdin', 'json'))
      throw new Error('Use --credential with one name and optional --replace or --stdin. Keep the value private.');
    if (!values.stdin && !terminal) throw new Error('Enter credentials in your private terminal or use --stdin with private redirected input.');
    return 'credential';
  }
  if (!values.json) {
    if (values.model && values.provider && only(...Object.keys(modelOptions))) return 'configure';
    throw new Error('Add --json to review choices or request an action. A contributor save requires both --provider and --model.');
  }
  if (values.feature?.some(id => !featureChoices.some(item => item.id === id)))
    throw new Error('Choose a listed --feature.');
  if (values['software-only']) {
    if (!values.feature || !only('json', 'software-only', 'feature', 'install'))
      throw new Error('Use --json --software-only with at least one --feature and optional --install.');
    return 'software-only';
  }
  if (values.start && !only('start', 'json', 'accept-endpoints'))
    throw new Error('Use --json --start separately after reviewing and applying your setup.');
  if (values.login !== undefined && !['yes', 'no'].includes(values.login))
    throw new Error('Choose --login yes or --login no.');
  if (values.restart !== undefined && (!values.apply || !['jobber', 'hindsight'].includes(values.restart)))
    throw new Error('Approve only the reviewed action with --apply --restart hindsight or --apply --restart jobber.');
  if (values.install && !values.apply) throw new Error('Review downloads before approving them with --apply --install.');
  if (values['accept-endpoints'] && !values.start && !values.apply)
    throw new Error('Approve custom destinations only with --apply or --start.');
  return values.start ? 'start' : values.apply ? 'apply' : 'review';
}

// Follow https://clig.dev/#help so help wins even with malformed options.
// One strict parse. Keep parse diagnostics private as they can include raw
// values. npm forwards options after -- https://docs.npmjs.com/cli/v11/commands/npm-run/#description
export async function setupCommand(args) {
  const json = args.includes('--json');
  if (args.includes('--help') || args.includes('-h')) return showHelp(json);
  const completed = [];
  let operation = 'usage';
  let wizardHome;
  try {
    const { values } = parseArgs({ args, options: setupOptions });
    operation = action(values);
    if (operation === 'wizard') wizardHome = (await import('./settings.mjs')).home;
    if (operation === 'software-only') {
      const result = await softwareOnly(values, completed);
      console.log(JSON.stringify({ ...result, completed }));
      return;
    }
    let result;
    if (operation === 'software-picker') {
      const { prepareSoftware } = await import('./setup-prompts.mjs');
      result = await prepareSoftware(completed);
    } else {
      const { runSetup } = await import('./setup.mjs');
      result = await runSetup(operation, values, completed);
    }
    if (operation === 'wizard' || operation === 'software-picker') {
      if (operation === 'software-picker' && completed.length) console.error('Completed steps  ' + completed.join(', '));
      // An incomplete setup can include a repair command even on the
      // first line. Keep commands and pasteable messages verbatim.
      const { prose, say } = await import('./setup-prompts.mjs');
      const [outcome, ...instructions] = result.next.split('\n');
      if (result.status === 'incomplete') say('\n' + outcome);
      else prose('\n' + outcome);
      if (instructions.length) console.error((instructions[0] ? '\n' : '') + instructions.join('\n'));
      if (['cancelled', 'needs-memory-login', 'incomplete'].includes(result.status)) process.exitCode = 1;
    }
  } catch (error) {
    const message = error.code?.startsWith('ERR_PARSE_ARGS') ? 'Check setup option names and required values.'
      : error.code === 'ERR_MODULE_NOT_FOUND' ? 'Check installed dependencies. Follow the installation instructions in README.md.'
      : error instanceof SyntaxError ? 'Check the private settings and runtime JSON files before retrying.'
      : error.message;
    const fallback = operation === 'usage' && args.length ? helpCommand : reviewCommand;
    const next = wizardHome
      ? (error.ownerMessage ?? message) + '\n' + ownerCommand(wizardHome, error.ownerAction)
      : message + '\n' + (error.resume ?? fallback);
    if (json) console.log(JSON.stringify({ status: 'blocked', operation, completed, software: error.software, modelReadiness: error.modelReadiness, next }));
    else {
      if (error.modelReadiness) (await import('./model-readiness.mjs')).showModelReadiness(error.modelReadiness);
      if (completed.length) console.error('Completed steps  ' + completed.join(', '));
      if (wizardHome && completed.includes('settings')) console.error('Settings saved. Setup is incomplete.');
      else if (wizardHome && completed.includes('stopped Jobber')) console.error('Jobber stopped. Check the completed steps before restarting.');
      else if (wizardHome && completed.length) console.error('Settings were not saved. Review the completed steps before retrying.');
      console.error(wizardHome ? '\n' + next : next);
    }
    // Let piped output finish. https://nodejs.org/api/process.html#processexitcode
    process.exitCode = 1;
  }
}

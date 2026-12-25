import { parseArgs } from 'node:util';

// Settings-free, shared by the setup command, model controls and help.
// https://nodejs.org/api/util.html#utilparseargsconfig
const string = { type: 'string' };
const repeated = { ...string, multiple: true };
const flag = { type: 'boolean' };
export const modelOptions = { provider: string, model: string, reasoning: string, speed: string, 'context-window': string };
const setupOptions = { help: { ...flag, short: 'h' }, json: flag, ...modelOptions,
  channel: repeated, remove: repeated, repair: repeated, 'remove-destination': repeated,
  'telegram-poll': repeated, 'telegram-webhook': repeated, pair: string,
  memory: string, 'memory-url': string, 'memory-provider': string, 'memory-login': flag, timezone: string,
  credential: string, stdin: flag, replace: flag, apply: flag, install: flag, start: flag, 'accept-endpoints': flag };

const descriptions = {
  help: 'Show help (-h) before opening private settings.',
  json: 'Review without changes unless you request an action. Print one JSON result.',
  provider: 'Main connection (chatgpt, openai, anthropic or gateway).',
  speed: 'Gateway speed (standard or fast). Fast requests priority and can cost more.',
  model: 'Exact main model ID. Include the provider prefix for Gateway.',
  reasoning: 'Reasoning effort for this selection.',
  'context-window': 'Verified context limit in tokens for this selection.',
  channel: 'Add terminal, linq, telegram, mcp or a2a. Name additional accounts like mcp:work.',
  remove: 'Remove a saved connection by ID.',
  repair: 'Repeat setup for one retained connection ID.',
  'remove-destination': 'Withdraw updates by destination reference.',
  'telegram-poll': 'Use a dedicated polling bot for this Telegram connection ID.',
  'telegram-webhook': 'Keep an existing HTTPS webhook for this Telegram connection ID.',
  pair: 'After startup, pair one Telegram connection ID privately. Use this option alone.',
  memory: 'Required Hindsight service (managed or external).',
  'memory-url': 'Hindsight API URL without credentials.',
  'memory-provider': 'Managed generator (chatgpt, openai, anthropic or another installed Hindsight provider).',
  'memory-login': 'Check Hindsight ChatGPT sign-in and plan permission, then offer login. Use alone in a private terminal after preparation.',
  timezone: 'IANA time zone for scheduling.',
  credential: 'Save one named credential privately as plaintext in .env. Never pass its value as an argument.',
  stdin: 'Read --credential from private single-line redirected input.',
  replace: 'Approve replacing the named --credential.',
  apply: 'Save reviewed settings and credentials. May check Telegram or Linq accounts.',
  install: 'With --apply, approve required software downloads and installation.',
  start: 'Build and start saved settings separately. Listeners, scheduled work and deliveries can resume and cost money.',
  'accept-endpoints': 'Approve reviewed custom destinations for this apply or start only.',
};

export const reviewCommand = 'npm run --silent setup -- --json';
const helpCommand = 'npm run --silent setup -- --help';

function showHelp(json) {
  const examples = ['npm run setup', reviewCommand, reviewCommand + ' --channel terminal --channel mcp:work'];
  const notes = [
    'Use the wizard in your own terminal or add choices to the JSON review. Repeat them with --apply to save.',
    'Resume in the same checkout and JOBBER_HOME. Register clients separately and verify replies and updates in each chat.',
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
  if (!keys.length) {
    if (!terminal) throw new Error('Setup needs a terminal for input and prompts. To review without saving, run');
    return 'wizard';
  }
  if (values['memory-login']) {
    if (!terminal || !only('memory-login'))
      throw new Error('Use npm run setup -- --memory-login alone in your private terminal.');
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
  if (values.start && !only('start', 'json', 'accept-endpoints'))
    throw new Error('Use --json --start separately after reviewing and applying your setup.');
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
  try {
    const { values } = parseArgs({ args, options: setupOptions });
    operation = action(values);
    const { runSetup } = await import('./setup.mjs');
    await runSetup(operation, values, completed);
  } catch (error) {
    const message = error.code?.startsWith('ERR_PARSE_ARGS') ? 'Check setup option names and required values.'
      : error.code === 'ERR_MODULE_NOT_FOUND' ? 'Check installed dependencies. Follow the installation instructions in README.md.'
      : error instanceof SyntaxError ? 'Check the private settings and runtime JSON files before retrying.'
      : error.message;
    const command = operation === 'usage' && args.length ? helpCommand : reviewCommand;
    const next = message + '\n' + command;
    if (json) console.log(JSON.stringify({ status: 'blocked', operation, completed, modelReadiness: error.modelReadiness, next }));
    else {
      if (error.modelReadiness) (await import('./model-readiness.mjs')).showModelReadiness(error.modelReadiness);
      if (completed.length) console.error('Completed steps  ' + completed.join(', '));
      console.error(next);
    }
    // Let piped output finish. https://nodejs.org/api/process.html#processexitcode
    process.exitCode = 1;
  }
}

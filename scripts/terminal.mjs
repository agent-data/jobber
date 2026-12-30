import { command } from './setup-commands.mjs';
export const help = `${command('setup')}   Review or finish setup.
${command('start')}   Start Jobber and resume background work.
${command('stop')}    Stop Jobber and its background work.
${command('status')}  Check services and scheduled work.
${command('uninstall')}   Review removal. Keep or erase local data.
${command('connect')}   Start a fresh terminal session.
${command('connect', '--session ID')}   Resume the displayed session ID.
${command('connect', '--print "prompt"')}   Send once in a separate session and exit.
${command('usage', '--session ID')}   Show session tokens and model costs.

Use /exit to disconnect and leave Jobber running. Use /new to end
the current session. Background work continues until you stop Jobber.`;

// Eve 1.27 checks both streams after we would have registered a destination.
// Match that check before opening or resuming a session. See docs/terminal.md.
export function canOpenTerminal() {
  return Boolean(process.stdin.isTTY && process.stdout.isTTY);
}

export function terminalOptions(operation, args) {
  const [flag, value] = args;
  if (!args.length && operation !== 'usage') return {};
  if (args.length === 2 && value.trim()) {
    if (operation === 'connect' && flag === '--print') return { prompt: value };
    if (operation !== 'remote-info' && ['--session', '--resume'].includes(flag) && /^[a-zA-Z0-9_][a-zA-Z0-9_-]*$/.test(value))
      return { sessionId: value };
  }
  console.error('Use one command and copy the full session ID shown by Jobber.\n' + help);
  process.exitCode = 1;
}

// Eve 1.27.0's bin entry exports the same bootstrap it runs as a subprocess.
// Supply Basic auth in memory so neither ps nor spawn diagnostics include it.
export async function operateTerminal(operation, options, baseUrl, authorization, main) {
  const runEveCli = async argv => (await import('../node_modules/eve/bin/eve.js')).runEveCli(argv);
  const args = ['remote', operation === 'remote-info' ? 'info' : 'connect', '--url', baseUrl, '-H', 'Authorization: ' + authorization];
  if (operation === 'remote-info') return runEveCli([...args, '--json']);
  if (options.prompt) return runEveCli([...args, '--print', '--', options.prompt]);
  if (operation === 'connect' && !canOpenTerminal()) {
    const resume = options.sessionId ? '--session ' + options.sessionId : '';
    console.error('Open an interactive terminal without redirecting input or output and run\n' + command('connect', resume));
    process.exitCode = 1;
    return;
  }
  const response = await fetch(baseUrl + '/eve/v1/terminal/session', {
    method: 'POST', headers: { authorization, 'content-type': 'application/json' }, redirect: 'error',
    body: JSON.stringify({ sessionId: options.sessionId, usage: operation === 'usage' }),
  });
  if (!response.ok) {
    const failure = await response.json().catch(() => null);
    // Jobber’s session route returns 410 for ended sessions and 409 for
    // incompatible Eve releases. Only the current shell knows how to return.
    if (options.sessionId && (response.status === 410 || response.status === 409)) {
      const reason = response.status === 410 ? 'This session has ended.' : 'This session belongs to an incompatible Eve version.';
      console.error(reason + ' To start a new conversation, run\n' + command('connect'));
    } else console.error(failure?.error ?? `Session unavailable. Check ${command('status')} and your session ID.`);
    process.exitCode = 1;
    return;
  }
  const { id, context } = await response.json();
  if (!id || (options.sessionId && id !== options.sessionId)) throw new Error(`Session ID mismatch. Check ${command('status')} before reconnecting.`);
  console.log('Jobber session ' + id + ' · Saved model ' + main.provider + '/' + main.model);
  if (operation === 'usage') {
    const { Client } = await import('eve/client');
    const { sessionReport } = await import('./session-report.mjs');
    const session = new Client({ baseUrl, headers: { authorization } }).sessions.attach(id);
    const { readSessionEvents } = await import('../models/context.mjs');
    let events;
    try {
      events = await readSessionEvents(session, 0);
    } catch {
      console.error(`Jobber could not read the retained session history. Check ${command('status')} and the session ID.`);
      process.exitCode = 1;
      return;
    }
    console.log(await sessionReport(events, session));
    return;
  }
  const resume = command('connect', '--session ' + id);
  console.log(context + ' · Resume with\n' + resume);
  await runEveCli([...args, '--name', 'Jobber', '--assistant-response-stats', 'tokens', '--session', id, '-H', 'X-Jobber-Terminal: interactive']);
  // Eve's --session targets the original ID. /new ends that session.
  // https://eve.dev/docs/reference/cli#eve-remote-connect
  if (!process.exitCode) console.log('To resume the opening chat unless you ended it with /new, run\n' + resume);
}

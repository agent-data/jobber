import { choiceList } from './choice-list.mjs';
import { ask, channelCheck, field, prose, say } from './setup-prompts.mjs';
import { recoverClaude, registerClaude } from './claude-registration.mjs';

export function describeClaude(profile) {
  prose('Claude Code can ask Jobber to use your files and run commands.');
  prose('Access applies to all your Claude Code projects.');
  say('');
  field('User settings   ', profile);
  say('');
  prose('Claude saves a copy of your owner password in user settings.');
  prose('It can inspect conversations and approve actions. Removing the skill leaves this access in place.');
  prose('\nThe Jobber skill helps Claude follow up on past searches.');
  prose('Other apps that read Claude skills may see these instructions.');
}

async function retry(message, action) {
  prose(message);
  return await ask(choiceList('Claude Code', [['retry', action], ['later', 'Finish later']])) === 'retry';
}

// Only explicit recovery may inspect the selected user entry. An uncertain
// native save enters recovery before another write can be offered.
export async function claudeRegistration({ shell, access, choice, write }) {
  for (;;) {
    const entry = await channelCheck('Checking Jobber’s local MCP tools', signal => access(choice, signal));
    if (!entry) {
      if (await retry('Cannot verify this Jobber and its saved access. Check the running service and selected connection.', 'Check again')) continue;
      return;
    }
    if (!write) {
      const status = recoverClaude(choice.profile, entry);
      if (status === 'match' || status === 'absent') return { status };
      const issue = status === 'conflict' ? 'The jobber entry points to a different service or credential.' :
        'Could not confirm the saved jobber entry.';
      if (await retry(issue + ' Check the user entry privately in Claude Code. Other scopes can take precedence.', 'Check again')) continue;
      return;
    }
    const status = await channelCheck('Adding Jobber to Claude Code', signal => registerClaude(shell, entry, signal));
    if (status === 'saved') return { status };
    if (status === 'unavailable') {
      if (await retry('Use Claude Code 2.1.327 or later from this terminal. Check that claude is on PATH.', 'Try again')) continue;
      return;
    }
    prose('Claude Code did not confirm a new entry. Checking the user registration privately.');
    write = false;
  }
}

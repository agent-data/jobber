import { join } from 'node:path';
import { choiceList } from './choice-list.mjs';
import { ask, channelCheck, choose, say } from './setup-prompts.mjs';
import { claudeTarget, recoverClaude, registerClaude } from './claude-registration.mjs';
import { callerSkill, installCallerSkill } from './caller-skill.mjs';

// This is an in-visit choice. A saved preference never authorizes a write.
export async function chooseClaude(shell, saved) {
  say('\nConnect Claude Code\n');
  const profile = claudeTarget(shell)?.profile;
  if (!profile) {
    say('Use an absolute CLAUDE_CONFIG_DIR in a private terminal.');
    await choose('Claude Code', [['later', 'Finish later']]);
    return { app: 'claude', ...saved, deferred: true };
  }
  if (saved?.profile && saved.profile !== profile) say('This terminal selects a different Claude profile. Check it before continuing.');
  say('Claude Code can ask Jobber to use your files and run commands.');
  say('Access applies to all your Claude Code projects.');
  say('User settings   ' + profile);
  say('Claude saves a copy of your owner password in user settings.');
  say('It can inspect conversations and approve actions. Removing the skill leaves this access in place.');
  say('\nThe Jobber skill helps Claude follow up on past searches.');
  say('Other apps that read Claude skills may see these instructions.\n');
  const answer = await ask(choiceList('Claude Code access', [
    ['skill', 'Connect and add the Jobber skill'], ['only', 'Connect without the skill'], ['later', 'Finish later'],
  ], { focus: saved?.skill === false ? 'only' : 'skill' }));
  return answer === 'later' ? { app: 'claude', profile, ...saved, deferred: true } :
    { app: 'claude', profile, skill: answer === 'skill' };
}

const later = ['later', 'Finish later'];

async function retry(message, action) {
  say(message);
  return await ask(choiceList('Claude Code', [['retry', action], later])) === 'retry';
}

// A prelaunch choice is valid only for the current visit. On return, first
// check the requested registration. The client owns the actual result.
export async function visitClaude({ shell, saved, approved, remember, access }) {
  const target = claudeTarget(shell);
  let choice = saved;
  function save(next) {
    remember(choice, next);
    choice = next;
  }
  function defer() {
    save({ ...choice, deferred: true });
    say('Finish Claude Code setup later.');
  }
  if (!target || shell.CLAUDECODE) {
    say('Run setup in a private terminal outside Claude Code. Use your intended profile and an absolute CLAUDE_CONFIG_DIR if set.');
    await choose('Claude Code', [later]);
    return defer();
  }
  const { root, profile } = target;
  const skill = join(root, 'skills', 'jobber');
  let recovery = !approved && choice.profile === profile && choice.skill !== undefined;
  if (recovery) say('\nClaude Code\nUser settings   ' + profile);
  let registered = false;
  for (;;) {
    if (!approved && !recovery) {
      const selected = await chooseClaude(shell, choice);
      save(selected);
      if (selected.deferred) return;
      approved = true;
    }
    const entry = await channelCheck('Checking Jobber’s local MCP tools', signal => access(choice, signal));
    if (!entry) {
      if (await retry('Cannot verify this Jobber and its saved access. Check the running service and selected connection.', 'Check again')) continue;
      return defer();
    }
    if (recovery) {
      const state = recoverClaude(profile, entry);
      registered = state === 'match';
      if (state === 'absent') {
        say('No user entry found. Check Claude Code 2.1.327 or later, write permissions and any other settings edits before trying again.');
        approved = recovery = false;
        continue;
      }
      if (!registered) {
        const issue = state === 'conflict' ? 'The jobber entry points to a different service or credential.' :
          'Could not confirm the saved jobber entry.';
        if (await retry(issue + ' Check the user entry privately in Claude Code. Other scopes can take precedence.', 'Check again')) continue;
        return defer();
      }
      say('✓ Jobber is already saved in Claude Code.');
    } else {
      const outcome = await channelCheck('Adding Jobber to Claude Code', signal => registerClaude(shell, entry, signal));
      if (outcome === 'unavailable') {
        if (await retry('Use Claude Code 2.1.327 or later from this terminal. Check that claude is on PATH.', 'Try again')) continue;
        return defer();
      }
      if (outcome !== 'saved') {
        // A signalled, failed or unrecognized confirmation can still leave
        // a saved credential. Enter recovery before offering another write.
        say('Claude Code did not confirm a new entry. Checking the user registration privately.');
        recovery = true;
        approved = false;
        continue;
      }
      say('✓ Jobber added to Claude Code');
      registered = true;
    }
    if (!choice.skill) break;
    const status = callerSkill(skill);
    if (status === 'match') {
      say('✓ Jobber skill already installed');
      break;
    }
    if (status !== 'absent') {
      if (await retry('Your existing Jobber skill could not be matched. Review it privately. Your registration is saved.', 'Check again')) {
        recovery = true;
        approved = false;
        continue;
      }
      defer();
      return registered;
    }
    if (!approved) {
      const answer = await ask(choiceList('Claude Code', [['add', 'Add the Jobber skill'], ['only', 'Continue without the skill'], later]));
      if (answer === 'later') {
        defer();
        return registered;
      }
      if (answer === 'only') {
        save({ app: 'claude', profile, skill: false });
        break;
      }
      // Owner input can outlive the registration or the selected service.
      const current = await access(choice);
      if (!current || recoverClaude(profile, current) !== 'match') continue;
    }
    const installed = installCallerSkill(skill);
    if (installed === 'installed' || installed === 'match') {
      say(installed === 'installed' ? '✓ Jobber skill installed' : '✓ Jobber skill already installed');
      break;
    }
    if (!await retry('Claude Code saved Jobber. Check the personal skill folder and permissions.', 'Check the skill again')) {
      defer();
      return registered;
    }
    approved = false;
    recovery = true;
  }
  if (choice.deferred) save({ app: 'claude', profile, skill: choice.skill });
  return registered;
}

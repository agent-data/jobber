import { clients } from './assistant-clients.mjs';
import { choiceList } from './choice-list.mjs';
import { ask, channelCheck, choose, say } from './setup-prompts.mjs';
import { codingProfile, codingRegistration, codingSkill } from './coding-clients.mjs';
import { callerSkill, installCallerSkill } from './caller-skill.mjs';
import { chooseClaude, visitClaude } from './claude-code.mjs';

export const automatic = app => ['claude', 'codex', 'opencode'].includes(app);
const later = ['later', 'Finish later'];

export async function chooseClient(shell, saved) {
  const { app } = saved;
  if (app === 'claude') return chooseClaude(shell, saved);
  const label = clients[app];
  say('\nConnect ' + label + '\n');
  const profile = codingProfile(app, shell);
  if (!profile) {
    say('Check your local ' + label + ' profile and use an absolute configuration path.');
    await choose(label, [later]);
    return { ...saved, deferred: true };
  }
  if (saved.profile && saved.profile !== profile)
    say('This terminal selects a different profile. Check it before continuing.');
  say(label + ' can ask Jobber to use your files and run commands.');
  say('Access applies across projects. This assistant can inspect conversations and approve actions.');
  say('User settings   ' + profile);
  say(app === 'codex' ? 'Codex stores a copy of your owner password in that file.' :
    'OpenCode reads the owner credential from a private jobber.auth file beside those settings.');
  say('Close other settings editors. Removing the skill leaves access in place.');
  say('\nThe Jobber skill helps ' + label + ' follow up on past searches.');
  say('Other apps that read your personal skills may see these instructions.\n');
  const answer = await ask(choiceList(label + ' access', [
    ['skill', 'Connect and add the Jobber skill'], ['only', 'Connect without the skill'], later,
  ], { focus: saved.skill === false ? 'only' : 'skill' }));
  return answer === 'later' ? { profile, ...saved, deferred: true } : { app, profile, skill: answer === 'skill' };
}

function help(app) {
  return app === 'codex' ? 'Check codex on PATH and the jobber server in your private config.toml. Use /mcp in a new session.' :
    'Check opencode v2 on PATH. Review mcp.servers.jobber, OAuth off and the private header file. Check /mcps in a new session.';
}

// A saved target starts with an offline comparison. Only this visit's
// explicit consent permits a new registration or skill. Unknown results
// cannot trigger a replacement. The client owns both the save and readback.
export async function visitClient(context) {
  const { saved, shell, remember, access } = context;
  const { app } = saved;
  if (app === 'claude') return visitClaude(context);
  const label = clients[app];
  let choice = saved;
  function save(next) {
    remember(choice, next);
    choice = next;
  }
  function defer() {
    save({ ...choice, deferred: true });
    say('Finish ' + label + ' setup later.');
  }
  let write = context.approved;
  let recover = choice.profile && choice.profile === codingProfile(app, shell) && choice.skill !== undefined;
  let addSkill = write;
  for (;;) {
    if (!recover) {
      save(await chooseClient(shell, choice));
      if (choice.deferred) return;
      write = addSkill = true;
    }
    recover = true;
    const { profile } = choice;
    const status = await channelCheck((write ? 'Adding Jobber to ' : 'Checking Jobber in ') + label, async signal => {
      const entry = await access(choice, signal);
      if (!entry) return 'unavailable';
      try { return await codingRegistration({ app, shell, profile, signal, entry, write }); }
      catch { /* The native error may include credentials. */ }
    });
    if (status === 'absent' && !write) {
      say('No saved Jobber registration in ' + label + '.');
      recover = false;
      continue;
    }
    if (status !== 'saved' && status !== 'match') {
      say(status === 'unavailable' ? 'Check Jobber’s running service before sharing access.' :
        status === 'conflict' ? 'A different Jobber entry or credential is already present.' :
        'Could not verify the private registration. A copied credential may still be valid.');
      say(help(app));
      if (await choose(label, [['check', 'Check again'], later]) === 'later') return defer();
      write = addSkill = false;
      continue;
    }
    say(status === 'saved' ? '✓ Jobber added to ' + label : '✓ Jobber is already saved in ' + label + '.');
    write = false;
    if (!choice.skill) break;
    const path = codingSkill(app, shell, profile);
    const skill = callerSkill(path);
    if (skill === 'match') {
      say('✓ Jobber skill already installed');
      break;
    }
    if (skill === 'absent' && !addSkill) {
      const answer = await ask(choiceList(label, [['add', 'Add the Jobber skill'], ['only', 'Continue without the skill'], later]));
      if (answer === 'later') { defer(); return true; }
      if (answer === 'only') { save({ app, profile, skill: false }); break; }
      addSkill = true;
      continue;
    }
    if (skill === 'absent' && installCallerSkill(path) === 'installed') {
      say('✓ Jobber skill installed');
      break;
    }
    say('Registration saved. Check the existing Jobber skill and permissions in ' + path + '.');
    const next = await choose(label, [['check', 'Check again'], ['only', 'Continue without the skill'], later]);
    if (next === 'later') { defer(); return true; }
    if (next === 'only') { save({ app, profile, skill: false }); break; }
    addSkill = false;
  }
  if (choice.deferred) save({ app, profile: choice.profile, skill: choice.skill });
  say('Check the Jobber tools in ' + (app === 'codex' ? '/mcp' : '/mcps') + ' in your intended project.');
  return true;
}

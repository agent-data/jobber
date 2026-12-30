import { join } from 'node:path';
import { clawSkill, profileId, profileRegistration, selectProfile } from './setup-profile.mjs';
import { instructions } from './setup-assistant.mjs';
import { clients } from './assistant-clients.mjs';
import { choiceList } from './choice-list.mjs';
import { ask, channelCheck, choose, say } from './setup-prompts.mjs';
import { codingProfile, codingRegistration, codingSkill } from './coding-clients.mjs';
import { callerSkill, installCallerSkill } from './caller-skill.mjs';
import { chooseClaude, visitClaude } from './claude-code.mjs';

const named = app => app === 'openclaw' || app === 'hermes';
export const automatic = app => named(app) || ['claude', 'codex', 'opencode'].includes(app);
const later = ['later', 'Finish later'];

export async function chooseClient(shell, saved) {
  const { app } = saved;
  if (app === 'claude') return chooseClaude(shell, saved);
  const label = clients[app];
  say('\nConnect ' + label + '\n');
  const profile = named(app) ? await selectProfile(app, shell) : codingProfile(app, shell);
  if (profile === null) {
    say('Finish ' + label + ' setup later.');
    return { ...saved, deferred: true };
  }
  if (!profile) {
    say(help(app));
    say('Check your local ' + label + ' profile and use an absolute configuration path.');
    await choose(label, [later]);
    return { ...saved, deferred: true };
  }
  if (saved.profile && saved.profile !== profile)
    say('This terminal selects a different profile. Check it before continuing.');
  say(label + ' can ask Jobber to use your files and run commands.');
  say('This assistant can inspect conversations and approve actions.');
  if (named(app)) {
    say('Profile   ' + profile);
    say('The profile’s .env will hold a copy of your owner password. Child processes can inherit it.');
    say(app === 'openclaw' ? 'Access applies across this Gateway. The skill goes to its default agent.' :
      'Access applies to this Hermes profile. Cloning the profile can copy the credential.');
  } else {
    say('User settings   ' + profile);
    say('Access applies across projects. Use a trusted project without a conflicting Jobber definition.');
    say(app === 'codex' ? 'Codex stores a copy of your owner password in that file.' :
      'OpenCode reads the owner credential from a private jobber.auth file beside those settings.');
  }
  say('Close other settings editors. Removing the skill leaves access in place.');
  say('\nThe Jobber skill helps ' + label + ' follow up on past searches.');
  say('Other apps that read your personal skills may see these instructions.\n');
  const answer = await ask(choiceList(label + ' access', [
    ['skill', 'Connect and add the Jobber skill'], ['only', 'Connect without the skill'], later,
  ], { focus: saved.skill === false ? 'only' : 'skill' }));
  return answer === 'later' ? { profile, ...saved, deferred: true } : { app, profile, skill: answer === 'skill' };
}

function help(app, profile) {
  const name = named(app) && profile && profileId(app, profile) || 'NAME';
  if (app === 'openclaw') return 'Check openclaw ' + (name === 'default' ? '' : '--profile ' + name + ' ') +
    'config file --json. Compare the private .env and mcp.servers.jobber there. See docs/mcp.md.';
  if (app === 'hermes') return 'Check hermes profile show ' + name +
    '. Compare the private .env and mcp_servers.jobber in config.yaml there. See docs/mcp.md.';
  return app === 'codex' ? 'Check codex on PATH and compare mcp_servers.jobber in your private config.toml. See docs/mcp.md.' :
    'Check opencode v2 on PATH. Compare mcp.servers.jobber, OAuth off and the private header file. See docs/mcp.md.';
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
  let recover = choice.profile && (named(app) || choice.profile === codingProfile(app, shell)) && choice.skill !== undefined;
  if (recover && !write) say(label + '   ' + choice.profile);
  let addSkill = write;
  for (;;) {
    if (!recover) {
      save(await chooseClient(shell, choice));
      if (choice.deferred) return;
      write = addSkill = true;
    }
    recover = true;
    const { profile } = choice;
    let address;
    const registration = await channelCheck((write ? 'Adding Jobber to ' : 'Checking Jobber in ') + label, async signal => {
      const entry = await access(choice, signal);
      if (!entry) return { status: 'unavailable' };
      address = entry.url;
      try {
        const target = { app, shell, profile, signal, entry, write };
        if (named(app)) return await profileRegistration(target);
        return { status: await codingRegistration(target) };
      } catch { /* The native error may include credentials. */ }
    });
    const status = registration?.status;
    if (status === 'absent' && !write) {
      say('No saved Jobber registration in ' + label + '.');
      recover = false;
      continue;
    }
    if (status !== 'saved' && status !== 'match') {
      if (status === 'absent' && address) {
        say('No Jobber entry was saved. Check this profile before adding it privately.');
        instructions(label, address, named(app) ? profileId(app, profile) : undefined);
      } else {
        say(status === 'unavailable' ? 'Check Jobber’s running service before sharing access.' :
          status === 'conflict' ? 'A different Jobber entry or credential is already present.' :
          'Could not verify the private registration. A copied credential may still be valid.');
        say(help(app, profile));
        say('Keep the current entry untouched. Confirm the address and credential before using it.');
      }
      if (await choose(label, [['check', 'Check again'], later]) === 'later') return defer();
      write = addSkill = false;
      continue;
    }
    say(status === 'saved' ? '✓ Jobber added to ' + label : '✓ Jobber is already saved in ' + label + '.');
    write = false;
    if (!choice.skill) break;
    let path, skill;
    if (app === 'openclaw') {
      skill = await channelCheck('Checking the default OpenClaw agent’s skill', async signal => {
        try { return await clawSkill({ app, profile, shell, signal, write: addSkill }); }
        catch { /* Preserve the registration and respect client install policy. */ }
      });
      if (skill === 'installed') {
        say('✓ Jobber skill installed');
        break;
      }
    } else if (app === 'hermes') {
      path = join(profile, 'skills', 'jobber');
      skill = callerSkill(path);
      if (skill === 'absent' && registration.customSkills) {
        say('Check hermes -p ' + profileId(app, profile) + ' skills list. Another skill directory may supply Jobber.');
        skill = 'unknown';
      }
    } else ({ path, skill } = codingSkill(app, shell, profile));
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
    if (skill === 'absent' && path && installCallerSkill(path) === 'installed') {
      say('✓ Jobber skill installed');
      break;
    }
    say('Registration saved. Check the Jobber skill and permissions in ' + (path ?? 'the default OpenClaw workspace') + '.');
    const next = await choose(label, [['check', 'Check again'], ['only', 'Continue without the skill'], later]);
    if (next === 'later') { defer(); return true; }
    if (next === 'only') { save({ app, profile, skill: false }); break; }
    addSkill = false;
  }
  if (choice.deferred) save({ app, profile: choice.profile, skill: choice.skill });
  if (app === 'openclaw') say('Check the loaded Jobber tools in your Gateway. A running Gateway may need to reload its environment.');
  else if (app === 'hermes') say('Check the Jobber tools in a new Hermes session or use /reload mcp.');
  else say('Check the Jobber tools in ' + (app === 'codex' ? '/mcp' : '/mcps') + ' in your intended project.');
  return true;
}

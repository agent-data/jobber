import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { clientProcess, clientOutput } from './coding-clients.mjs';
import { join, resolve, basename, dirname, isAbsolute } from 'node:path';
import { callerSkill, callerSkillSource } from './caller-skill.mjs';
import { text } from '@clack/prompts';
import { ask, chooseExplicit, output, field, prose, say } from './setup-prompts.mjs';
import { home, settings, launchShell } from './settings.mjs';

// Verify only the explicitly chosen private profile. The legacy manual
// guide also uses this guard before preparing a credential without a client.
function localProfile(claw, name, env) {
  if (!name || !/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(name)) return;
  const root = claw ? join(env.OPENCLAW_HOME || env.HOME, '.openclaw' + (name === 'default' ? '' : '-' + name))
    : join(env.HOME, '.hermes', name === 'default' ? '' : 'profiles/' + name);
  const config = join(root, claw ? 'openclaw.json' : 'config.yaml');
  const source = claw ? config : root;
  const mismatch = claw ? env.OPENCLAW_PROFILE && env.OPENCLAW_PROFILE !== name ||
    env.OPENCLAW_STATE_DIR && env.OPENCLAW_STATE_DIR !== root || env.OPENCLAW_CONFIG_PATH && env.OPENCLAW_CONFIG_PATH !== config ||
    env.OPENCLAW_GATEWAY_URL || env.OPENCLAW_CONTAINER ||
    env.OPENCLAW_NIX_MODE === '1' || env.OPENCLAW_CONFIG_READONLY === '1'
    : env.HERMES_HOME && env.HERMES_HOME !== root || env.HERMES_MANAGED || env.HERMES_MANAGED_DIR ||
    env.HERMES_CONTAINER || !['', 'file'].includes((env.HERMES_CONFIG_BACKEND ?? '').trim().toLowerCase()) ||
    env.HERMES_REAL_HOME && env.HERMES_REAL_HOME !== env.HOME;
  if (mismatch || root !== resolve(root) || /[\x00-\x1f\x7f]/.test(root)) return;
  const python = settings().values.hindsight.python;
  function inspect(save, entry, write) {
    const result = spawnSync(existsSync(python) ? python : 'python3',
      ['-I', '-B', join(import.meta.dirname, 'assistant-profile.py')], {
        input: JSON.stringify({ root, home, claw, save, entry, write, inherited: env.JOBBER_MCP_AUTHORIZATION }),
        env: { PATH: env.PATH }, encoding: 'utf8', timeout: 5000,
      });
    if (result.status === 0) return JSON.parse(result.stdout);
  }
  return { root, name, source, inspect };
}

async function profileName(claw) {
  prose('Use a local, private profile you control. Check its active path in the intended assistant environment.');
  say('');
  const input = await ask(text({ output, message: 'Local profile ID (default or a name, blank to finish later)',
    validate: value => !value || (claw ? /^[a-z0-9][a-z0-9_-]{0,63}$/i : /^[a-z0-9][a-z0-9_-]{0,63}$/).test(value)
      ? undefined : 'Use the profile ID from your client.' }));
  if (input) return input.toLowerCase() === 'default' ? 'default' : input;
}

export async function selectProfile(app, shell) {
  const claw = app === 'openclaw';
  const name = await profileName(claw);
  return name ? localProfile(claw, name, shell)?.root : null;
}

export function profileId(app, profile) {
  const base = basename(profile);
  if (app === 'openclaw') {
    if (base === '.openclaw') return 'default';
    return /^\.openclaw-([a-z0-9][a-z0-9_-]{0,63})$/i.exec(base)?.[1];
  }
  if (base === '.hermes') return 'default';
  if (/^[a-z0-9][a-z0-9_-]{0,63}$/.test(base)) return base;
}

function selected({ app, shell, profile }) {
  const target = localProfile(app === 'openclaw', profileId(app, profile), shell);
  if (target?.root === profile) return target;
}

function clawCommand(shell, name, signal) {
  const args = name === 'default' ? [] : ['--profile', name];
  const options = clientProcess(shell, signal, ['OPENCLAW_HOME', 'OPENCLAW_STATE_DIR', 'OPENCLAW_CONFIG_PATH', 'OPENCLAW_PROFILE']);
  return (...command) => clientOutput('openclaw', [...args, ...command], options);
}

// The client's own configuration operation saves only the literal reference.
// Recheck the private entry and header even after an ambiguous command result.
export async function profileRegistration(options) {
  const { app, shell, signal, entry, write } = options;
  const target = selected(options);
  const identity = target?.inspect();
  if (!identity) return;
  const { name, inspect, source } = target;
  const claw = app === 'openclaw';
  const run = claw ? clawCommand(shell, name, signal) :
    (...command) => clientOutput('hermes', command, clientProcess(shell, signal, ['HERMES_HOME', 'HERMES_REAL_HOME']));
  const actual = claw ? JSON.parse(await run('config', 'file', '--json')).path :
    (await run('profile', 'show', name)).match(/^Path:[ \t]+(.+)$/m)?.[1];
  if (actual !== source || signal.aborted) return;
  const before = inspect(identity, entry, write);
  if (!write || !['saved', 'reused'].includes(before?.status)) return before;
  const reference = '${JOBBER_MCP_AUTHORIZATION}';
  try {
    if (claw) await run('mcp', 'add', 'jobber', '--url', entry.url, '--transport', 'streamable-http',
      '--header', 'Authorization=' + reference, '--no-probe');
    else await run('-p', name, 'config', 'set', 'mcp_servers.jobber',
      JSON.stringify({ url: entry.url, headers: { Authorization: reference } }));
  } catch { /* A failed CLI can still leave a saved entry. */ }
  const after = inspect(undefined, entry, false);
  return after?.status === 'match' ? { ...after, status: 'saved' } : after;
}

export async function clawSkill(options) {
  const target = selected(options);
  if (!target) return;
  const run = clawCommand(options.shell, target.name, options.signal);
  const agents = JSON.parse(await run('agents', 'list', '--json'));
  const agent = agents.find(item => item.isDefault);
  if (!agent?.id || !isAbsolute(agent.workspace)) return;
  const path = join(agent.workspace, 'skills', 'jobber');
  // Only the selected agent knows which shared or workspace copy wins.
  // A failure to inspect the Gateway never authorizes shadowing a skill.
  async function visible() {
    try {
      const info = JSON.parse(await run('skills', 'info', 'jobber', '--agent', agent.id, '--json'));
      if (info.name === 'jobber' && info.eligible && !info.disabled && !info.blockedByAllowlist &&
          isAbsolute(info.filePath) && basename(info.filePath) === 'SKILL.md') return dirname(info.filePath);
    } catch (error) {
      if (error.code !== 1 || options.signal.aborted) return;
      const result = JSON.parse(error.stdout);
      if (result.ok === false && result.skill === 'jobber' && result.error?.type === 'cli_error' &&
          result.error.message === 'Skill "jobber" not found.') return null;
    }
  }
  const previous = await visible();
  if (previous) return callerSkill(previous, { openclaw: true }) === 'match' ? 'match' : 'conflict';
  if (previous !== null || callerSkill(path, { openclaw: true }) !== 'absent') return;
  if (!options.write) return 'absent';
  const source = callerSkillSource();
  if (!source) return;
  try { await run('skills', 'install', source, '--agent', agent.id, '--json'); }
  catch { /* Verify the saved skill without bypassing install policy. */ }
  if (await visible() === path && callerSkill(path, { openclaw: true }) === 'match') return 'installed';
}

export async function prepareProfile(app, current) {
  const claw = app === 'OpenClaw';
  const name = await profileName(claw);
  if (!name) return;
  const target = localProfile(claw, name, launchShell);
  if (!target) return prose('Cannot verify this local profile. Check its path and routing before continuing.');
  const { root, source, inspect } = target;
  say(claw ? 'Verify this local Gateway’s state directory and run openclaw ' +
    (name === 'default' ? '' : '--profile ' + name + ' ') + 'config file --json.'
    : 'Run hermes profile show ' + name + ' and verify the local agent’s Path.');
  prose('Enter that path to check local routing and private profile settings. Leave blank to go back.');
  say('');
  const path = await ask(text({ output, message: 'Absolute path from ' + app }));
  if (!path) return;
  const manual = () => {
    prose('\nUse the selected profile’s private credential manager to supply the complete HTTP Basic header.');
    prose('Follow the registration steps with the variable reference. Never put the value in a command or a chat.');
    prose('If private access is unavailable, finish later. Check existing variables and permissions. See docs/mcp.md.');
  };
  const unsafe = () => {
    prose('Unable to verify the private profile or credential. Check existing settings and permissions before retrying.');
    manual();
  };
  if (path !== source) return unsafe();
  const identity = inspect();
  if (!identity) return unsafe();
  prose('\nGive ' + app + ' access to Jobber?');
  prose(app + ' will have the same access to Jobber as you.');
  prose('It can ask Jobber to use your files and run commands.');
  prose('\nProfile       ' + app + ' · ' + name);
  field('Save a copy   ', join(root, '.env'));
  prose('\nOther processes can inherit this long-lived credential. Removing the connection leaves the copy valid.');
  prose('Remove JOBBER_MCP_AUTHORIZATION in this profile separately. Refresh it if your Jobber password changes.');
  const action = await chooseExplicit('Private access', [
    ['save', 'Save credential for this profile'], ['manual', 'Show manual instructions'], ['back', 'Back'],
  ], 'back');
  if (action === 'back') return;
  if (action === 'manual') { manual(); return; }
  if (!await current()) {
    prose('Jobber’s address or readiness changed. Refresh before continuing.');
    return;
  }
  const result = inspect(identity);
  if (!['saved', 'reused'].includes(result)) return unsafe();
  prose('\nCredential ' + result + ' for ' + app + ' · ' + name + '. Registration and access are unverified.');
  prose('Open a fresh client to load it. Jobber did not restart your assistant or subscribe it to updates.');
  return name;
}

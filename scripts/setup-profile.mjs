import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { text } from '@clack/prompts';
import { ask, choose, output, say } from './setup-prompts.mjs';
import { home, settings } from './settings.mjs';

// Never run the host or search its profiles. Ask for the actual location the
// owner sees in that app, and compare its profile and private state on disk.
// Credentials never enter Node's command arguments or the helper's output.
export async function prepareProfile(app, current) {
  const claw = app === 'OpenClaw';
  say('Use a local, private profile you control. Check its active path in the intended assistant environment.');
  const input = await ask(text({ output, message: 'Local profile ID (default or a named profile)',
    validate: value => (claw ? /^[a-z0-9][a-z0-9_-]{0,63}$/i : /^[a-z0-9][a-z0-9_-]{0,63}$/).test(value ?? '')
      ? undefined : 'Use the profile ID from your client.' }));
  const name = input.toLowerCase() === 'default' ? 'default' : input;
  const env = process.env;
  const root = claw ? join(env.OPENCLAW_HOME || homedir(), '.openclaw' + (name === 'default' ? '' : '-' + name))
    : join(homedir(), '.hermes', name === 'default' ? '' : 'profiles/' + name);
  const config = join(root, claw ? 'openclaw.json' : 'config.yaml');
  const source = claw ? config : root;
  say(claw ? 'Verify this local Gateway’s state directory and run openclaw ' +
    (name === 'default' ? '' : '--profile ' + name + ' ') + 'config file --json.'
    : 'Run hermes profile show ' + name + ' and verify the local agent’s Path.');
  say('Enter that path to check local routing and private profile settings. Leave blank to go back.');
  const path = await ask(text({ output, message: 'Absolute path from ' + app }));
  if (!path) return;
  const manual = () => {
    say('Use the selected profile’s private credential manager to supply the complete HTTP Basic header.');
    say('Follow the registration steps with the variable reference. Never put the value in a command or a chat.');
    say('If private access is unavailable, finish later. Check existing variables and permissions. See docs/mcp.md.');
  };
  const unsafe = () => {
    say('Unable to verify the private profile or credential. Check existing settings and permissions before retrying.');
    manual();
  };
  const mismatch = claw ? env.OPENCLAW_PROFILE && env.OPENCLAW_PROFILE !== name ||
    env.OPENCLAW_STATE_DIR && env.OPENCLAW_STATE_DIR !== root || env.OPENCLAW_CONFIG_PATH && env.OPENCLAW_CONFIG_PATH !== config ||
    env.OPENCLAW_GATEWAY_URL || env.OPENCLAW_CONTAINER ||
    env.OPENCLAW_NIX_MODE === '1' || env.OPENCLAW_CONFIG_READONLY === '1'
    : env.HERMES_HOME && env.HERMES_HOME !== root || env.HERMES_MANAGED || env.HERMES_MANAGED_DIR ||
    env.HERMES_CONTAINER || !['', 'file'].includes((env.HERMES_CONFIG_BACKEND ?? '').trim().toLowerCase()) ||
    env.HERMES_REAL_HOME && env.HERMES_REAL_HOME !== homedir();
  if (mismatch || path !== source || root !== resolve(root) || /[\x00-\x1f\x7f]/.test(root)) return unsafe();
  const python = settings().values.hindsight.python;
  function inspect(save) {
    const result = spawnSync(existsSync(python) ? python : 'python3',
      ['-I', '-B', join(import.meta.dirname, 'assistant-profile.py')], {
        input: JSON.stringify({ root, home, claw, save, inherited: save ? env.JOBBER_MCP_AUTHORIZATION : undefined }),
        env: { PATH: env.PATH }, encoding: 'utf8', timeout: 5000,
      });
    if (result.status === 0) return result.stdout.trim();
  }
  const identity = inspect();
  if (!identity) return unsafe();
  say('Give ' + app + ' access to Jobber?');
  say(app + ' will have the same access to Jobber as you.');
  say('It can ask Jobber to use your files and run commands.');
  say('Profile       ' + app + ' · ' + name);
  say('Save a copy   ' + join(root, '.env'));
  say('Other processes can inherit this long-lived credential. Removing the connection leaves the copy valid.');
  say('Remove JOBBER_MCP_AUTHORIZATION in this profile separately. Refresh it if your Jobber password changes.');
  const action = await choose('Private access', [
    ['save', 'Save credential for this profile'], ['manual', 'Show manual instructions'], ['back', 'Back'],
  ], 'back');
  if (action === 'back') return;
  if (action === 'manual') { manual(); return; }
  if (!await current()) {
    say('Jobber’s address or readiness changed. Refresh before continuing.');
    return;
  }
  const result = inspect(identity);
  if (!['saved', 'reused'].includes(result)) return unsafe();
  say('Credential ' + result + ' for ' + app + ' · ' + name + '. Registration and access are unverified.');
  say('Open a fresh client to load it. Jobber did not restart your assistant or subscribe it to updates.');
  return name;
}


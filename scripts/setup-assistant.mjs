import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { callerUrl } from './connections.mjs';
import { ownedProcess } from './process-identity.mjs';
import { home } from './settings.mjs';
import { choose, say } from './setup-prompts.mjs';
import { quote } from './setup-commands.mjs';

const clients = ['OpenClaw', 'Hermes', 'Claude Code', 'Codex', 'OpenCode', 'Other MCP app'];
const later = ['later', 'Finish later'];
const reference = '${JOBBER_MCP_AUTHORIZATION}';

// A stale receipt can name a port that now belongs to another service.
// Refresh just this installation without reading a password, checking
// Hindsight or contacting an assistant. See docs/mcp.md.
async function liveAddress(item) {
  try {
    const path = join(home, 'runtime.json');
    const receipt = JSON.parse(readFileSync(path, 'utf8'));
    const url = callerUrl(item.channel, receipt);
    if (!url || receipt.home !== home || resolve(receipt.appRoot) !== resolve(import.meta.dirname, '..') ||
        !receipt.notifications.connections.some(entry => entry.id === item.id) ||
        !ownedProcess(receipt.eve.process, path)) return;
    const response = await fetch(new URL('/eve/v1/health', url), { signal: AbortSignal.timeout(5000), redirect: 'error' });
    await response.body?.cancel();
    if (response.ok) return url;
  } catch {
    // Do not forward receipt contents or transport diagnostics.
  }
}

function instructions(app, url, profile) {
  if (!url) return say('No verified local address. Refresh Jobber before giving access.');
  if (!app) {
    say('Read the public Agent Card without credentials at ' + url);
    say('Verify JSONRPC 1.0 at exactly ' + new URL(url).origin + '/eve/v1/a2a');
    say('Use HTTP Basic only there, JSON and A2A-Version: 1.0. A2A push is unavailable.');
    say('Verify the card and Basic support in your local A2A app. Use MCP for OpenClaw or Hermes.');
  } else {
    say('Use Streamable HTTP at ' + url);
    if (app === 'OpenClaw') {
      const command = profile === 'default' ? 'openclaw' : 'openclaw --profile ' + (profile ?? 'NAME');
      if (!profile) say('Replace NAME with your local profile. Omit --profile NAME for the default Gateway.');
      say('After preparing private access, add the server in that profile. Update only the URL if already registered.');
      say(command + ' mcp add jobber --url ' + quote(url) + ' --transport streamable-http --header ' + quote('Authorization=' + reference) + ' --no-probe');
      say('Check mcp status. With the Gateway stopped, run ' + command + ' mcp probe jobber --json. Otherwise check its loaded tools.');
    } else if (app === 'Hermes') {
      say('After preparing private access, merge these fields into the selected agent’s config.yaml. Keep other entries.');
      say('mcp_servers:\n  jobber:\n    url: "' + url + '"\n    headers:\n      Authorization: "' + reference + '"');
      say('The API key prompt uses Bearer. Use the header above instead.');
      say('Open a fresh client and check tools with hermes -p ' + (profile ?? 'NAME') + ' mcp test jobber.');
    } else if (app === 'Claude Code') {
      say('From this checkout with Claude Code 2.1.327 or later, register privately in user scope. This stores a copy of your owner credential.');
      say('cd ' + quote(resolve(import.meta.dirname, '..')) + ' && JOBBER_HOME=' + quote(home) + ' npm run setup:claude');
      say('Check Jobber in /mcp. Verify the scope before changing an existing registration.');
    } else if (app === 'Codex') {
      say('In your intended Codex config.toml, use a private variable available to that client. A desktop app may use another environment.');
      say('[mcp_servers.jobber]\nurl = "' + url + '"\nenv_http_headers = { Authorization = "JOBBER_MCP_AUTHORIZATION" }');
      say('Check codex mcp list for settings, then /mcp for tools.');
    } else if (app === 'OpenCode') {
      say('In your private OpenCode configuration, use mcp.jobber (v1) or mcp.servers.jobber (v2).');
      say(JSON.stringify({ type: 'remote', url, oauth: false, headers: { Authorization: '{env:JOBBER_MCP_AUTHORIZATION}' } }));
      say('Check opencode mcp list and your client’s tools view.');
    } else say('Add a server named jobber in the local app’s MCP settings. Use its private HTTP Basic credential interface.');
    if (['OpenCode', 'Codex', 'Other MCP app'].includes(app))
      say('Your app must privately supply the complete HTTP Basic header. If it cannot do this safely, finish later.');
    say('Check the five tools · agent_start, agent_send, agent_get, agent_update and agent_cancel.');
  }
  if (!app || app === 'Other MCP app') say('Use a private credential manager for jobber-local and the password in ' + join(home, 'connection.json'));
  say('Confirm a reply separately. Updates need a separate receiver. See docs/mcp.md.');
}

export async function assistantGuide(item, receivers) {
  say('Jobber is running. Finish connecting in your assistant.');
  say('Sharing access lets your assistant use files and run commands as you.');
  say('Recheck Jobber’s address after a restart. Keep diagnostics private.');
  for (const receiver of receivers) say([receiver.kind, receiver.purpose, receiver.delivery, receiver.next].filter(Boolean).join(' · '));
  const mcp = item.channel === 'mcp';
  let url = item.url;
  for (;;) {
    const app = mcp && await choose('Which instructions would you like?', [...clients.map(name => [name, name]), later]);
    if (app === 'later') return;
    let profile;
    for (;;) {
      instructions(app, url, profile);
      const canPrepare = url && ['OpenClaw', 'Hermes'].includes(app);
      const action = await choose('Next for ' + item.id, [
        ...(canPrepare ? [['profile', 'Prepare access for a local ' + app + ' profile']] : []),
        ['refresh', 'Refresh Jobber’s address and status'],
        ...(mcp ? [['back', 'Choose another assistant']] : []), later,
      ]);
      if (action === 'later') return;
      if (action === 'back') break;
      if (action === 'refresh') {
        url = await liveAddress(item);
        if (url) say('Jobber is responding. Assistant access is still unverified.');
      } else {
        const { prepareProfile } = await import('./setup-profile.mjs');
        profile = await prepareProfile(app, async () => url === await liveAddress(item));
      }
    }
  }
}


import { isDeepStrictEqual } from 'node:util';
import { join, resolve } from 'node:path';
import { selectedConnections } from './connections.mjs';
import { mcpAccess, ownedEndpoint } from './assistant-access.mjs';
import { home, readSettingsFile } from './settings.mjs';
import { choose, chooseExplicit, field, prose, say } from './setup-prompts.mjs';
import { quote } from './setup-commands.mjs';
import { clients as labels } from './assistant-clients.mjs';

const clients = Object.values(labels).filter(name => name !== labels.a2a);
const later = ['later', 'Finish later'];
const reference = '${JOBBER_MCP_AUTHORIZATION}';

// Only the wizard has a saved target. Bind this visit's approval to that
// exact app and profile before passing its service evidence to discovery.
function sameSelection(item, assistant) {
  const saved = selectedConnections(readSettingsFile()).find(entry => entry.id === item.id);
  return saved?.channel === item.channel && isDeepStrictEqual(saved.assistant, assistant);
}

export function assistantAccess() {
  const verify = mcpAccess();
  return async (item, live, assistant, options) => {
    if (item.channel === 'mcp' && sameSelection(item, assistant))
      return verify({ url: item.url, live }, options);
  };
}

async function liveAddress(item, live, assistant, access, options) {
  if (item.channel === 'mcp') return (await access(item, live, assistant, options))?.url;
  try {
    if (!sameSelection(item, assistant)) return;
    const url = ownedEndpoint(item.channel, { url: item.url, live })?.url;
    if (!url) return;
    const response = await fetch(url, { signal: AbortSignal.timeout(5000), redirect: 'error' });
    const card = response.ok && await response.json();
    if (card?.supportedInterfaces?.some(entry => entry.protocolBinding === 'JSONRPC' &&
        entry.protocolVersion === '1.0' && entry.url === live.origin + '/eve/v1/a2a')) return url;
  } catch { /* Keep endpoint diagnostics private. */ }
}

export function instructions(app, url, profile) {
  say('');
  if (!url) return prose('No verified local address. Reopen setup and check live services before giving access.');
  if (!app) {
    field('Read the public Agent Card without credentials at ', url);
    field('Verify A2A 1.0 over JSON-RPC 2.0 at exactly ', new URL(url).origin + '/eve/v1/a2a');
    prose('Use HTTP Basic only there, JSON and A2A-Version: 1.0. A2A push is unavailable.');
    prose('Confirm the card and Basic support in your local A2A app before adding the credential.');
  } else {
    field('Use Streamable HTTP at ', url);
    say('');
    if (app === 'OpenClaw') {
      const command = profile === 'default' ? 'openclaw' : 'openclaw --profile ' + (profile ?? 'NAME');
      if (!profile) prose('Replace NAME with your local profile. Omit --profile NAME for the default Gateway.');
      prose('Check the private credential and confirm the name is unused before adding it in that profile.');
      say('');
      say(command + ' mcp add jobber --url ' + quote(url) + ' --transport streamable-http --header ' + quote('Authorization=' + reference) + ' --no-probe');
      say('');
      say('Confirm the saved URL and header source first. With the Gateway stopped, run ' + command + ' mcp probe jobber --json. Otherwise check its loaded tools.');
    } else if (app === 'Hermes') {
      prose('After preparing private access, merge these fields into the selected agent’s config.yaml. Keep other entries.');
      say('');
      say('mcp_servers:\n  jobber:\n    url: "' + url + '"\n    headers:\n      Authorization: "' + reference + '"');
      say('');
      prose('The API key prompt uses Bearer. Use the header above instead.');
      say('After checking the saved URL and credential, verify tools with hermes -p ' + (profile ?? 'NAME') + ' mcp test jobber.');
    } else if (app === 'Claude Code') {
      prose('From this checkout with Claude Code 2.1.327 or later, register privately in user scope. This stores a copy of your owner credential.');
      say('');
      say('cd ' + quote(resolve(import.meta.dirname, '..')) + ' && JOBBER_HOME=' + quote(home) + ' npm run setup:claude');
      say('');
      prose('Check Jobber in /mcp. Verify the scope before changing an existing registration.');
    } else if (app === 'Codex') {
      prose('In your intended Codex config.toml, use a private variable available to that client. A desktop app may use another environment.');
      say('');
      say('[mcp_servers.jobber]\nurl = "' + url + '"\nenv_http_headers = { Authorization = "JOBBER_MCP_AUTHORIZATION" }');
      say('');
      prose('Check codex mcp list for settings, then /mcp for tools.');
    } else if (app === 'OpenCode') {
      prose('In your private OpenCode configuration, use mcp.jobber (v1) or mcp.servers.jobber (v2).');
      say('');
      say(JSON.stringify({ type: 'remote', url, oauth: false, headers: { Authorization: '{env:JOBBER_MCP_AUTHORIZATION}' } }));
      say('');
      prose('Check opencode mcp list and your client’s tools view.');
    } else prose('Add a server named jobber in the local app’s MCP settings. Use its private HTTP Basic credential interface.');
    if (['OpenCode', 'Codex', 'Other MCP app'].includes(app))
      prose('Your app must privately supply the complete HTTP Basic header. If it cannot do this safely, finish later.');
    prose('\nCheck the five tools · agent_start, agent_send, agent_get, agent_update and agent_cancel.');
  }
  if (!app || app === 'Other MCP app') field('Use a private credential manager for jobber-local and the password in ', join(home, 'connection.json'));
  prose('Confirm a reply separately. Updates need a separate receiver. See docs/mcp.md.');
}

export async function assistantGuide(item, receivers, live, assistant, access) {
  prose('\nJobber is running. Finish connecting in your assistant.');
  prose('Sharing access lets your assistant use files and run commands as you.');
  prose('Recheck Jobber’s address after a restart. Keep diagnostics private.');
  for (const receiver of receivers) say([receiver.kind, receiver.purpose, receiver.delivery, receiver.next].filter(Boolean).join(' · '));
  const mcp = item.channel === 'mcp';
  let url = await liveAddress(item, live, assistant, access);
  const selected = labels[assistant?.app];
  for (;;) {
    const app = mcp && (selected ?? await choose('Which instructions would you like?', [...clients.map(name => [name, name]), later]));
    if (app === 'later') return;
    let profile;
    for (;;) {
      instructions(app, url, profile);
      const canPrepare = url && ['OpenClaw', 'Hermes'].includes(app);
      const action = await chooseExplicit('Finish connecting your ' + (mcp ? 'MCP' : 'A2A') + ' app', [
        ...(canPrepare ? [['profile', 'Prepare access for a local ' + app + ' profile']] : []),
        ['refresh', 'Refresh Jobber’s address and status'],
        ...(mcp && !selected ? [['back', 'Choose another assistant']] : []), later,
      ]);
      if (action === 'later') return;
      if (action === 'back') break;
      if (action === 'refresh') {
        url = await liveAddress(item, live, assistant, access, { refresh: true });
        if (url) prose('Jobber is responding. Assistant access is still unverified.');
      } else {
        const { prepareProfile } = await import('./setup-profile.mjs');
        profile = await prepareProfile(app, async () => url === await liveAddress(item, live, assistant, access));
      }
    }
  }
}

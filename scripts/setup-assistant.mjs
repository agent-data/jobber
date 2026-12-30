import { isDeepStrictEqual } from 'node:util';
import { join, resolve } from 'node:path';
import { callerUrl, selectedConnections } from './connections.mjs';
import { connectionPassword, receiptPath, runtimeRecord } from './activation.mjs';
import { ownedProcess } from './process-identity.mjs';
import { home, readSettingsFile } from './settings.mjs';
import { choose, say } from './setup-prompts.mjs';
import { quote } from './setup-commands.mjs';
import { httpEntry } from './claude-registration.mjs';
import { clients as labels } from './assistant-clients.mjs';

const clients = Object.values(labels).filter(name => name !== labels.a2a);
const later = ['later', 'Finish later'];
const reference = '${JOBBER_MCP_AUTHORIZATION}';

// A saved name is not a service grant. Bind approval to this specific
// installation, launch and selected profile. Never follow redirects while
// verifying a private header. See docs/mcp.md#setup-and-running-services.
function localTarget(item, live, assistant) {
  const saved = selectedConnections(readSettingsFile()).find(entry => entry.id === item.id);
  if (!saved || saved.channel !== item.channel || !isDeepStrictEqual(saved.assistant, assistant)) return;
  const receipt = runtimeRecord();
  const url = callerUrl(item.channel, receipt);
  if (!url || url !== item.url || receipt.startedAt !== live.startedAt || receipt.eve.url !== live.origin ||
      !isDeepStrictEqual(receipt.eve.process, live.identity) || !ownedProcess(receipt.eve.process, receiptPath)) return;
  return url;
}

export function assistantAccess() {
  let verified;
  return async (item, live, assistant, signal) => {
    try {
      const url = localTarget(item, live, assistant);
      if (!url || item.channel !== 'mcp') return;
      const entry = httpEntry(url, connectionPassword());
      // Native MCP serves all clients. Reuse protocol discovery only
      // after rechecking the selected app, live process, URL and header.
      if (verified?.start === live.startedAt && isDeepStrictEqual(verified.entry, entry)) return entry;
      const { Client, StreamableHTTPClientTransport } = await import('@modelcontextprotocol/client');
      const client = new Client({ name: 'jobber-setup', version: '1.0.0' });
      try {
        await client.connect(new StreamableHTTPClientTransport(new URL(url), {
          requestInit: { headers: entry.headers, redirect: 'error' },
        }), { signal });
        const { tools } = await client.listTools(undefined, { signal });
        const available = new Set(tools.map(tool => tool.name));
        if (!['agent_start', 'agent_send', 'agent_get', 'agent_update', 'agent_cancel'].every(name => available.has(name))) return;
      } finally { await client.close(); }
      verified = { start: live.startedAt, entry };
      return entry;
    } catch {
      // A transport or JSON diagnostic can include credential material.
    }
  };
}

async function liveAddress(item, live, assistant, access) {
  if (item.channel === 'mcp') return (await access(item, live, assistant))?.url;
  try {
    const url = localTarget(item, live, assistant);
    if (!url) return;
    const response = await fetch(url, { signal: AbortSignal.timeout(5000), redirect: 'error' });
    const card = response.ok && await response.json();
    if (card?.supportedInterfaces?.some(entry => entry.protocolBinding === 'JSONRPC' &&
        entry.protocolVersion === '1.0' && entry.url === live.origin + '/eve/v1/a2a')) return url;
  } catch { /* Keep endpoint diagnostics private. */ }
}

export function instructions(app, url, profile) {
  if (!url) return say('No verified local address. Refresh Jobber before giving access.');
  if (!app) {
    say('Read the public Agent Card without credentials at ' + url);
    say('Verify A2A 1.0 over JSON-RPC 2.0 at exactly ' + new URL(url).origin + '/eve/v1/a2a');
    say('Use HTTP Basic only there, JSON and A2A-Version: 1.0. A2A push is unavailable.');
    say('Confirm the card and Basic support in your local A2A app before adding the credential.');
  } else {
    say('Use Streamable HTTP at ' + url);
    if (app === 'OpenClaw') {
      const command = profile === 'default' ? 'openclaw' : 'openclaw --profile ' + (profile ?? 'NAME');
      if (!profile) say('Replace NAME with your local profile. Omit --profile NAME for the default Gateway.');
      say('Check the private credential and confirm the name is unused before adding it in that profile.');
      say(command + ' mcp add jobber --url ' + quote(url) + ' --transport streamable-http --header ' + quote('Authorization=' + reference) + ' --no-probe');
      say('Confirm the saved URL and header source first. With the Gateway stopped, run ' + command + ' mcp probe jobber --json. Otherwise check its loaded tools.');
    } else if (app === 'Hermes') {
      say('After preparing private access, merge these fields into the selected agent’s config.yaml. Keep other entries.');
      say('mcp_servers:\n  jobber:\n    url: "' + url + '"\n    headers:\n      Authorization: "' + reference + '"');
      say('The API key prompt uses Bearer. Use the header above instead.');
      say('After checking the saved URL and credential, verify tools with hermes -p ' + (profile ?? 'NAME') + ' mcp test jobber.');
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

export async function assistantGuide(item, receivers, live, assistant, access) {
  say('Jobber is running. Finish connecting in your assistant.');
  say('Sharing access lets your assistant use files and run commands as you.');
  say('Recheck Jobber’s address after a restart. Keep diagnostics private.');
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
      const action = await choose('Finish connecting your ' + (mcp ? 'MCP' : 'A2A') + ' app', [
        ...(canPrepare ? [['profile', 'Prepare access for a local ' + app + ' profile']] : []),
        ['refresh', 'Refresh Jobber’s address and status'],
        ...(mcp && !selected ? [['back', 'Choose another assistant']] : []), later,
      ]);
      if (action === 'later') return;
      if (action === 'back') break;
      if (action === 'refresh') {
        url = await liveAddress(item, live, assistant, access);
        if (url) say('Jobber is responding. Assistant access is still unverified.');
      } else {
        const { prepareProfile } = await import('./setup-profile.mjs');
        profile = await prepareProfile(app, async () => url === await liveAddress(item, live, assistant, access));
      }
    }
  }
}

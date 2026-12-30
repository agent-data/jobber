// No settings import. Standalone registration verifies the same owned
// loopback service as the wizard without loading Jobber’s private .env.
import { isDeepStrictEqual } from 'node:util';
import { callerUrl } from './connections.mjs';
import { connectionPassword, receiptPath, runtimeRecord } from './runtime-record.mjs';
import { ownedProcess } from './process-identity.mjs';

export function ownedEndpoint(channel, expected) {
  const receipt = runtimeRecord();
  const url = callerUrl(channel, receipt);
  if (!url || !receipt.eve.process) return;
  if (expected && (url !== expected.url || receipt.startedAt !== expected.live.startedAt ||
      receipt.eve.url !== expected.live.origin || !isDeepStrictEqual(receipt.eve.process, expected.live.identity))) return;
  if (ownedProcess(receipt.eve.process, receiptPath)) return { url, start: receipt.startedAt };
}

function httpEntry(url, password) {
  const Authorization = 'Basic ' + Buffer.from('jobber-local:' + password).toString('base64');
  return { type: 'http', url, headers: { Authorization } };
}

// A deliberate refresh discards earlier evidence even if discovery fails.
// See docs/mcp.md#setup-and-running-services.
export function mcpAccess() {
  let verified;
  return async (expected, { signal, refresh } = {}) => {
    if (refresh) verified = undefined;
    try {
      const endpoint = ownedEndpoint('mcp', expected);
      if (!endpoint) return;
      const { url, start } = endpoint;
      const entry = httpEntry(url, connectionPassword());
      if (verified?.start === start && isDeepStrictEqual(verified.entry, entry)) return entry;
      verified = undefined;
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
      verified = { start, entry };
      return entry;
    } catch {
      // A transport or JSON diagnostic can include credential material.
    }
  };
}

import assert from 'node:assert/strict';
import { cpSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { startFixture } from './personal-memory/fixture.mjs';

// Exercise the shipped channels with Eve's real pre-inference cancellation hook.
// A cancelled turn tests ownership and retrieval, never an answer or approval.
async function discover({ url, env }) {
  const response = await fetch(url + '/.well-known/agent-card.json');
  assert.equal(response.status, 200);
  const body = await response.text();
  assert.ok(!body.includes(env.JOBBER_CONNECTION_PASSWORD));
  const card = JSON.parse(body);
  assert.equal(card.capabilities.pushNotifications, false);
  assert.deepEqual(card.skills.map(skill => skill.id).sort(), ['learn-preferences', 'maintain-search', 'research-opportunities']);
  assert.equal(card.securitySchemes.basic.httpAuthSecurityScheme.scheme, 'Basic');
  assert.deepEqual(card.supportedInterfaces, [
    { protocolBinding: 'JSONRPC', protocolVersion: '1.0', url: url + '/eve/v1/a2a' },
  ]);
  for (const [path, method] of [['/eve/v1/a2a', 'POST'], ['/eve/v1/mcp', 'GET']]) {
    const denied = await fetch(url + path, { method });
    assert.equal(denied.status, 401);
    assert.match(denied.headers.get('www-authenticate'), /^Basic /);
  }
}

async function mcp({ url, env }, name, use) {
  const client = new Client({ name, version: '1.0.0' });
  const authorization = 'Basic ' + Buffer.from('jobber-local:' + env.JOBBER_CONNECTION_PASSWORD).toString('base64');
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL('/eve/v1/mcp', url), {
      requestInit: { headers: { authorization } },
    }));
    return await use(async (name, args) => {
      const result = await client.callTool({ name, arguments: args }, { signal: AbortSignal.timeout(10000) });
      assert.ok(!result.isError, result.structuredContent?.error?.code);
      return result.structuredContent;
    });
  } finally {
    await client.close();
  }
}

async function settled(call, row) {
  const { invocationId, deliveryId } = row;
  const deadline = Date.now() + 15000;
  while (row.status === 'working' && Date.now() < deadline) {
    await sleep(row.pollAfterMs);
    row = await call('agent_get', { invocationId, deliveryId });
  }
  assert.equal(row.status, 'cancelled');
  assert.equal(row.deliveryStatus, 'settled');
  return row;
}

function message(text, contextId) {
  return { message: { messageId: crypto.randomUUID(), role: 'ROLE_USER', parts: [{ text }], contextId } };
}

async function rpc({ client }, method, params, version = true) {
  const headers = { 'content-type': 'application/json' };
  if (version) headers['a2a-version'] = '1.0';
  const response = await client.fetch('/eve/v1/a2a', {
    method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(30000),
  });
  assert.equal(response.status, 200);
  return response.json();
}

async function send(server, params) {
  const { result, error } = await rpc(server, 'SendMessage', params);
  assert.equal(error?.code, undefined);
  assert.equal(result.task.status.state, 'TASK_STATE_CANCELED');
  return result.task;
}

test('trusted callers continue separate MCP and A2A conversations on a new port', async t => {
  const first = await startFixture(t, ({ root }) => {
    for (const file of ['channels/mcp.ts', 'channels/a2a.ts', 'skills']) {
      cpSync(join(import.meta.dirname, '../agent', file), join(root, 'agent', file), { recursive: true });
    }
  }, { memory: false });
  await discover(first);
  const original = await mcp(first, 'alpha', call => call('agent_start', { message: 'What are my preferences?' }));
  const prior = await mcp(first, 'beta', async call => {
    const selected = await settled(call, original);
    const read = await call('agent_get', { invocationId: original.invocationId, deliveryId: original.deliveryId });
    assert.equal(read.turnId, selected.turnId);
    return read;
  });
  const { invocationId, deliveryId } = prior;
  const initial = message('Show only this week.');
  const task = await send(first, initial);
  assert.notEqual(task.contextId, invocationId);

  const next = await first.restart();
  assert.notEqual(next.url, first.url);
  await discover(next);
  await mcp(next, 'beta', async call => {
    const sent = await call('agent_send', { invocationId, message: 'What about last week?' });
    const followUp = await settled(call, sent);
    assert.equal(followUp.invocationId, invocationId);
    assert.notEqual(followUp.turnId, prior.turnId);
    assert.equal((await call('agent_get', { invocationId, deliveryId })).turnId, prior.turnId);
  });
  const query = { id: task.id, historyLength: 0 };
  assert.equal((await rpc(next, 'GetTask', query, false)).error?.code, -32009);
  assert.equal((await rpc(next, 'GetTask', query)).result?.id, task.id);
  assert.equal((await send(next, initial)).id, task.id);
  const later = await send(next, message('Consider remote roles.', task.contextId));
  assert.equal(later.contextId, task.contextId);
  assert.notEqual(later.id, task.id);
  for (const id of [invocationId, task.contextId]) {
    const { events } = await next.client.sessions.attach(id).snapshot({ signal: AbortSignal.timeout(10000) });
    assert.equal(events.filter(e => e.type === 'delivery.consumed').length, 2);
    assert.ok(!events.some(e => e.type === 'model.started'));
  }
});

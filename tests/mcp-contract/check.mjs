import assert from 'node:assert/strict';
import test from 'node:test';
const endpoint = process.env.MCP_CHECK_ENDPOINT;
const password = process.env.MCP_CHECK_PASSWORD;
if (!endpoint || !password) throw new Error('MCP_CHECK_ENDPOINT and MCP_CHECK_PASSWORD are required.');
const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Basic ${Buffer.from(`jobber-local:${password}`).toString('base64')}`, 'mcp-protocol-version': '2025-11-25' };
async function request(method, params) {
  const response = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, ...(params ? { params } : {}) }) });
  assert.equal(response.status, 200);
  const body = await response.text();
  const value = JSON.parse(response.headers.get('content-type')?.includes('text/event-stream')
    ? body.split('\n').filter(line => line.startsWith('data: ')).map(line => line.slice(6)).join('\n')
    : body);
  if (value.error) throw new Error(JSON.stringify(value.error));
  return value.result;
}
test('MCP publishes start, send, selected reads, pending answers, and cancellation', async () => {
  const { tools } = await request('tools/list');
  assert.deepEqual(tools.map(tool => tool.name), ['agent_start', 'agent_send', 'agent_get', 'agent_update', 'agent_cancel']);
  const byName = Object.fromEntries(tools.map(tool => [tool.name, tool]));
  assert.deepEqual(byName.agent_send.inputSchema.required.toSorted(), ['invocationId', 'message']);
  assert.deepEqual(byName.agent_send.inputSchema.properties.turnPolicy.enum, ['steer', 'queue']);
  assert.deepEqual(byName.agent_get.inputSchema.required, ['invocationId']);
  assert.equal(byName.agent_get.inputSchema.properties.deliveryId.type, 'string');
  assert.deepEqual(byName.agent_update.inputSchema.required.toSorted(), ['invocationId', 'responses']);
  assert.deepEqual(byName.agent_cancel.inputSchema.required, ['invocationId']);
  for (const variant of byName.agent_get.outputSchema.oneOf) {
    assert.equal(variant.properties.deliveryId.type, 'string');
    assert.equal(variant.properties.turnId.type, 'string');
    assert.deepEqual(variant.properties.deliveryStatus.enum, ['unobserved', 'admitted', 'consumed', 'settled']);
    assert.deepEqual(variant.properties.deliveryOutcome.enum, ['handled', 'awaiting-input', 'applied', 'ignored', 'refused', 'failed']);
    assert.equal(variant.properties.deliveryReason.type, 'string');
  }
});

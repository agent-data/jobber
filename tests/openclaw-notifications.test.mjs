import assert from 'node:assert/strict';
import test from 'node:test';
import { notificationDestination, sameRecipient } from '../notifications/destination.mjs';

// Authored Jobber settings, not an observed native host configuration or receipt.
const selection = {
  kind: 'openclaw', executable: 'openclaw', profile: 'default',
  stateDirectory: '/tmp/jobber-openclaw-input', configPath: '/tmp/jobber-openclaw-input/openclaw.json',
  gatewayUrl: 'ws://127.0.0.1:18789', agentId: 'work', channel: 'slack', accountId: 'default',
  to: 'channel:C123456', threadId: '1712345678.901234', sessionKey: 'agent:work:slack:channel:c123456',
};

test('OpenClaw selection retains the native owner and messaging recipient', () => {
  assert.deepEqual(notificationDestination(selection), selection);
  assert.equal(sameRecipient(selection, { ...selection, executable: '/usr/local/bin/openclaw' }), true);
  for (const field of ['profile', 'stateDirectory', 'configPath', 'gatewayUrl', 'agentId', 'channel', 'accountId', 'to', 'threadId', 'sessionKey']) {
    assert.equal(sameRecipient(selection, { ...selection, [field]: `${selection[field]}-changed` }), false, field);
  }
  assert.equal(sameRecipient(selection, null), false);
  for (const field of ['executable', 'profile', 'stateDirectory', 'configPath', 'gatewayUrl', 'agentId', 'channel', 'accountId', 'to']) {
    const incomplete = { ...selection }; delete incomplete[field];
    assert.throws(() => notificationDestination(incomplete), new RegExp(field));
  }
  assert.throws(() => notificationDestination({ ...selection, channel: 'webchat' }), /messaging channel/);
  assert.throws(() => notificationDestination({ ...selection, gatewayUrl: 'ws://user:secret@localhost:18789' }), /native authentication/);
});

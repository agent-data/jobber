import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { startFixture } from './fixture.mjs';

test('direct and assistant conversations use the same personal memory and separate histories', async t => {
  const { client, requests } = await startFixture(t, ({ root }) => {
    // Register native A2A under a different name to exercise channel discovery.
    writeFileSync(join(root, 'agent/channels/assistant.ts'), `
      import { a2aChannel } from 'eve/channels/a2a';
      import { localAuthentication } from '../lib/local-auth';
      export default a2aChannel({ auth: localAuthentication });
    `);
  });
  const signal = AbortSignal.timeout(15000);
  const direct = 'I prefer individual contributor roles.';
  const { session, delivery } = await client.sessions.create({ message: direct, signal });
  await delivery.result({ signal });

  const parts = [{ text: 'What are my preferences?' }, { text: 'Include my latest correction.' }];
  const response = await client.fetch('/eve/v1/a2a', {
    method: 'POST', headers: { 'content-type': 'application/json', 'a2a-version': '1.0' }, signal,
    body: JSON.stringify({
      jsonrpc: '2.0', id: 1, method: 'SendMessage',
      params: { message: { messageId: crypto.randomUUID(), role: 'ROLE_USER', parts } },
    }),
  });
  assert.equal(response.status, 200);
  const { result, error } = await response.json();
  assert.equal(error, undefined);
  const { task } = result;
  assert.equal(task.status.state, 'TASK_STATE_CANCELED');
  assert.notEqual(task.contextId, session.id);

  async function words(conversation) {
    const { events } = await conversation.snapshot({ signal });
    assert.equal(events.find(e => e.type === 'turn.settled')?.data.outcome, 'cancelled');
    assert.ok(!events.some(e => e.type === 'model.started'));
    return events.filter(e => e.type === 'delivery.consumed').flatMap(e => e.data.parts.map(p => p.text));
  }
  assert.deepEqual(await words(session), [direct]);
  assert.deepEqual(await words(client.sessions.attach(task.contextId)), parts.map(p => p.text));
  assert.deepEqual(requests.map(r => r.body.query), [direct, 'What are my preferences? Include my latest correction.']);
  assert.match(requests[0].path, /\/memories\/recall$/);
  assert.equal(requests[1].path, requests[0].path);
});

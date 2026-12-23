// Isolated tools-only Eve fixture. See README.md. This diagnostic stores
// originals. No worker is launched here.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { call } from './check.mjs';

test('separate direct chats, assistant actions and subscriptions remain identifiable across restart', async () => {
  const { destinations } = await call('list_notification_destinations', {});
  const find = kind => destinations.find(item => item.kind === kind);
  for (const kind of ['openclaw', 'hermes']) {
    const direct = find(kind);
    const action = find(kind + '-action');
    assert.equal(direct.purpose, 'direct');
    assert.equal(action.purpose, 'action');
    assert.equal(action.connection_id, direct.connection_id);
    assert.ok(action.action_ref);
    assert.notEqual(action.destination_ref, direct.destination_ref);
    assert.ok(direct.thread_id);
  }
  assert.ok(find('openclaw').channel);
  assert.ok(find('hermes').platform);
  assert.equal(find('mcp-events').purpose, 'subscription');
  assert.doesNotMatch(JSON.stringify(destinations), /webhookUrl|secretEnv|127\.0\.0\.1|\/webhooks\//);
  const path = process.env.ASSISTANT_RECEIVER_RESULT;
  if (process.env.NOTIFICATION_CHECK_READ_ONLY === '1') {
    for (const saved of JSON.parse(readFileSync(path, 'utf8'))) {
      const current = await call('get_notification', { notification_id: saved.id });
      if (process.env.ASSISTANT_CHECK_REFUSED === '1') {
        const failure = current.attempts.find(event => event.kind === 'failed');
        assert.equal(failure.details.definitelyUnsent, true);
        const cause = failure.details.nativeEvidence?.cause;
        assert.equal(cause?.code, 'ECONNREFUSED', failure.details.message);
        assert.equal(cause.port, Number(new URL(saved.destination.webhookUrl).port));
        assert.equal(current.attempts.find(event => event.kind === 'submitting').details.boundary.kind, saved.destination.kind);
        assert.deepEqual({ ...current, attempts: [] }, saved);
      } else assert.deepEqual(current, saved);
    }
    return;
  }
  const originals = [];
  for (const destination of destinations.filter(item => item.purpose === 'action' || item.kind === 'hermes')) {
    const original = await call('notify_user', { message: 'Check my selected ' + destination.kind + ' receiver.', findings: [],
      destination_ref: destination.destination_ref });
    assert.equal(original.destination.kind, destination.kind);
    assert.equal(original.destination_ref, destination.destination_ref);
    assert.equal(original.delivery, 'pending');
    assert.deepEqual(original.host_evidence, []);
    assert.deepEqual(await call('get_notification', { notification_id: original.id }), original);
    originals.push(original);
  }
  writeFileSync(path, JSON.stringify(originals));
});

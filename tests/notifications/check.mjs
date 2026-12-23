import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, writeFileSync } from 'node:fs';

const endpoint = process.env.NOTIFICATION_CHECK_ENDPOINT;
const password = process.env.NOTIFICATION_CHECK_PASSWORD;
if (!endpoint || !password) throw new Error('NOTIFICATION_CHECK_ENDPOINT and NOTIFICATION_CHECK_PASSWORD are required.');

export async function request(method, params) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json', accept: 'application/json, text/event-stream',
      authorization: `Basic ${Buffer.from(`notification-check:${password}`).toString('base64')}`,
      'mcp-protocol-version': '2025-11-25',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  assert.equal(response.status, 200);
  const body = await response.text();
  const result = JSON.parse(response.headers.get('content-type')?.includes('text/event-stream')
    ? body.split('\n').filter(line => line.startsWith('data: ')).map(line => line.slice(6)).join('\n')
    : body);
  assert.equal(result.error, undefined, JSON.stringify(result.error));
  return result.result;
}

export async function call(name, args) {
  const result = await request('tools/call', { name, arguments: args });
  assert.notEqual(result.isError, true, JSON.stringify(result));
  return result.structuredContent ?? JSON.parse(result.content.find(part => part.type === 'text').text);
}

test('public tools preserve and inspect a finished notification without running a model', async () => {
  const { tools } = await request('tools/list', {});
  assert.deepEqual(tools.map(tool => tool.name).sort(), ['get_notification', 'list_notification_destinations', 'notify_user']);
  const { description } = tools.find(tool => tool.name === 'notify_user');
  assert.match(description, /\blive\b.*\breply\b/i);
  assert.match(description, /unattended.*end/i);
});

if (process.env.NOTIFICATION_CHECK_RESULT) test('an original update remains readable through the public tool after restart', async t => {
  const path = process.env.NOTIFICATION_CHECK_RESULT;
  if (process.env.NOTIFICATION_CHECK_READ_ONLY === '1') {
    const original = JSON.parse(readFileSync(path, 'utf8'));
    assert.deepEqual(await call('get_notification', { notification_id: original.id }), original);
    return;
  }
  const message = 'Jobber transport check: preserve this original update and its creation time.';
  const blocked = process.env.NOTIFICATION_CHECK_UNRESOLVED === '1';
  const ref = blocked ? undefined : process.env.NOTIFICATION_CHECK_SELECTION;
  if (!blocked) {
    const { destinations } = await call('list_notification_destinations', {});
    assert.ok(destinations.some(item => item.authorized && item.destination_ref === ref),
      'Set NOTIFICATION_CHECK_SELECTION to a verified reference from this fixture.');
  }
  const original = await call('notify_user', { message, findings: [], destination_ref: ref });
  assert.equal(original.message, message);
  assert.deepEqual(original.findings, []);
  assert.equal(original.custody, 'persisted');
  assert.equal(original.delivery, blocked ? 'blocked' : 'pending');
  assert.equal(original.routing.requested_destination_ref, ref ?? null);
  assert.deepEqual(original.attempts, []);
  if (blocked) {
    assert.equal(original.routing.state, 'unresolved');
    assert.equal(original.destination, null);
    assert.equal(original.queue_job_id, null);
  } else {
    assert.equal(original.destination_ref, ref);
    assert.ok(original.queue_job_id);
  }
  assert.deepEqual(original.host_evidence, []);
  assert.ok(original.id && original.created_at);
  assert.ok(original.origin.session_id && original.origin.turn_id && original.origin.call_id);
  assert.deepEqual(await call('get_notification', { notification_id: original.id }), original);
  // Eve gives direct calls a virtual turn without a serving channel or schedule.
  assert.equal(original.origin.channel, 'unknown');
  assert.equal(original.origin.schedule, undefined);
  writeFileSync(path, JSON.stringify(original, null, 2) + '\n');

  if (process.env.NOTIFICATION_CHECK_REPLAY === '1') await t.test('repeating an update keeps its original routing and text', async () => {
    // Direct MCP calls each get a fresh virtual turn. Replay the real origin at
    // the persistence boundary, then inspect the public result and native queue.
    const { createStorage } = await import('../../scheduling/runtime.mjs');
    const { runtimeNotifications } = await import('../../notifications/destination.mjs');
    assert.ok(process.env.JOBBER_SCHEDULER_DATABASE_URL, 'Supply the same isolated scheduler database.');
    const { destinations } = await call('list_notification_destinations', {});
    const other = destinations.find(item => item.authorized && item.destination_ref !== original.destination_ref);
    assert.ok(other, 'Enroll an alternate destination in the isolated fixture.');
    const store = createStorage(process.env.JOBBER_SCHEDULER_DATABASE_URL, {
      applicationName: 'jobber-notification-replay', schedule: false, supervise: false, migrate: false,
    });
    try {
      await store.boss.start();
      assert.deepEqual(await store.notifications.get({ id: original.id }), original);
      const repeat = message => store.notifications.persist({
        message, findings: original.findings, origin: original.origin, destinationRef: other.destination_ref,
        resolveDestination: ref => store.notifications.destinations.resolve(ref, runtimeNotifications()),
      });
      assert.deepEqual(await repeat(original.message), original);
      await assert.rejects(repeat('Correction for a later turn.'), /later turn/);
      assert.deepEqual(await call('get_notification', { notification_id: original.id }), original);
      if (original.queue_job_id) {
        const jobs = await store.boss.findJobs(original.queue_name, { key: original.id });
        assert.deepEqual(jobs.map(job => job.id), [original.queue_job_id]);
      }
    } finally { await store.close(); }
  });
});

if (process.env.NOTIFICATION_CHECK_DISCOVERY === '1') test('established destinations are discoverable while unestablished selection remains retained and unsent', async () => {
  const path = process.env.NOTIFICATION_CHECK_RESULT + '.discovery';
  const listed = await call('list_notification_destinations', {});
  const linq = listed.destinations.find(item => item.kind === 'linq');
  assert.ok(linq);
  assert.equal(linq.authorized, true);
  assert.equal(linq.reachability, 'unknown');
  assert.equal(linq.provenance.source, 'verified_setup');
  if (process.env.NOTIFICATION_CHECK_READ_ONLY === '1') {
    const saved = JSON.parse(readFileSync(path, 'utf8'));
    assert.deepEqual(listed, saved.listed);
    for (const original of [saved.unknown, saved.selected])
      assert.deepEqual(await call('get_notification', { notification_id: original.id }), original);
    return;
  }
  const unknown = await call('notify_user', { message: 'Retain this authored update when its selected reference is not established.', findings: [], destination_ref: 'unestablished-user-selection' });
  assert.equal(unknown.custody, 'persisted');
  assert.equal(unknown.delivery, 'blocked');
  assert.equal(unknown.routing.reason.code, 'destination_unavailable');
  assert.equal(unknown.routing.requested_destination_ref, 'unestablished-user-selection');
  assert.equal(unknown.destination, null); assert.equal(unknown.queue_job_id, null);
  const selected = await call('notify_user', { message: 'Retain this authored update for the verified existing conversation without sending.', findings: [], destination_ref: linq.destination_ref });
  assert.equal(selected.delivery, 'pending');
  assert.equal(selected.routing.state, 'selected');
  assert.equal(selected.destination_ref, linq.destination_ref);
  assert.equal(selected.destination.kind, 'linq');
  assert.equal(selected.queue_name, 'jobber.notification.background');
  assert.equal(selected.destination.chatId, linq.conversation_ref);
  assert.ok(selected.queue_job_id);
  assert.deepEqual(selected.attempts, []); assert.deepEqual(selected.host_evidence, []);
  writeFileSync(path, JSON.stringify({ listed, unknown, selected }, null, 2) + '\n');
});

if (process.env.NOTIFICATION_CHECK_REFERENCES) test('discovery matches the selected receiver references across restart', async () => {
  const listed = await call('list_notification_destinations', {});
  assert.deepEqual(listed.destinations.map(item => item.destination_ref).sort(),
    process.env.NOTIFICATION_CHECK_REFERENCES.split(',').sort());
  for (const item of listed.destinations) assert.equal(item.reachability, 'unknown');
});

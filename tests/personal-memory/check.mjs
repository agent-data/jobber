import assert from 'node:assert/strict';
import { cpSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { startFixture } from './fixture.mjs';

test('automatic memory through an isolated Eve session', async t => {
  const { root, requests, client, holdDisconnect } = await startFixture(t, ({ root }) => {
    cpSync(join(import.meta.dirname, 'context.ts'), join(root, 'agent/channels/eve.ts'));
    // Withhold one real hook delivery. Eve's stream still records both messages.
    const hook = join(root, 'agent/hooks/automatic-memory.ts');
    renameSync(hook, join(root, 'agent/lib/probe-hook.ts'));
    writeFileSync(hook, `
      import { defineHook } from 'eve/hooks';
      import original from '../lib/probe-hook';
      export default defineHook({ events: {
        ...original.events,
        'delivery.consumed'(event, ctx) {
          if (event.data.parts.some(p => p.kind === 'text' && p.text === 'Actually, pause updates.')) return;
          return original.events['delivery.consumed'](event, ctx);
        },
      } });
    `);
  });

  await t.test('a dropped recall connection warns and lets Eve reach the model boundary', async () => {
    const { session, delivery } = await client.sessions.create({ message: 'Show my search preferences.' });
    const events = await Array.fromAsync(delivery.stream({ signal: AbortSignal.timeout(12000) }));
    assert.match(requests[0].path, /\/memories\/recall$/);
    assert.equal(events.find(e => e.type === 'turn.settled')?.data.outcome, 'cancelled');
    assert.ok(events.some(e => e.type === 'model.requested'));
    const log = readFileSync(join(root, 'eve.log'), 'utf8');
    const warnings = log.split('\n').filter(line => line.includes('hindsight.failed')).map(line => JSON.parse(line));
    assert.equal(warnings.length, 1);
    const [warning] = warnings;
    assert.equal(warning.phase, 'recall');
    assert.equal(warning.sessionId, session.id);
    assert.equal(warning.turnId, events.find(e => e.type === 'turn.settled').data.turnId);
    assert.ok(warning.operationId.includes(warning.turnId));
    assert.equal(warning.reason, 'UND_ERR_SOCKET');
    assert.doesNotMatch(log, /\[hindsight-eve\]|localAddress|SocketError|\/banks\/|Show my search preferences/);
  });

  await t.test('automatic recall uses only the new words in a follow-up', async () => {
    const before = requests.length;
    const message = 'Only direct replies, please.';
    const { delivery } = await client.sessions.create({ message });
    const events = await Array.fromAsync(delivery.stream({ signal: AbortSignal.timeout(12000) }));
    assert.equal(events.find(e => e.type === 'turn.settled')?.data.outcome, 'cancelled');
    assert.deepEqual(requests.slice(before).map(r => r.body.query), [message]);
  });

  await t.test('a literal reply never reuses the preceding message as fresh testimony', async () => {
    const first = 'Can I edit my search later?';
    const last = 'Please explain how.';
    const before = requests.length;
    const { session, delivery } = await client.sessions.create({ message: first });
    await delivery.result({ signal: AbortSignal.timeout(12000) });
    const text = 'Yes, you can edit it.';
    const result = await client.fetch('/eve/v1/probe/literal', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId: session.id, text }), signal: AbortSignal.timeout(15000),
    });
    assert.equal(result.status, 200);
    assert.equal((await result.json()).reply, text);

    // Wait through the next delivery so the prior turn's effects have finished.
    const followUp = await session.send(last);
    await followUp.result({ signal: AbortSignal.timeout(12000) });
    assert.deepEqual(requests.slice(before).map(r => r.body.query ?? r.body.items[0].content), [first, last]);
  });

  async function queued(correction) {
    const before = requests.length;
    const release = holdDisconnect();
    const signal = AbortSignal.timeout(12000);
    let pending;
    try {
      const { session, delivery } = await client.sessions.create({ message: 'What can I change?', signal });
      const first = await session.send('Send updates weekly.', { turnPolicy: 'queue', signal });
      const second = await session.send(correction, { turnPolicy: 'queue', signal });
      pending = [delivery, first, second];
    } finally {
      release();
    }
    for (const sent of pending) assert.equal((await sent.result({ signal })).outcome, 'handled');
    return requests.slice(before).map(r => r.body.query);
  }

  await t.test('queued corrections reach automatic recall together in delivery order', async () => {
    assert.deepEqual(await queued('Only on Mondays.'), ['What can I change?', 'Send updates weekly. Only on Mondays.']);
  });

  await t.test('missing a queued correction suppresses a partial automatic query', async () => {
    assert.deepEqual(await queued('Actually, pause updates.'), ['What can I change?']);
  });
});

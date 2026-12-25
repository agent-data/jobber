import assert from 'node:assert/strict';
import { cpSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { startFixture } from './fixture.mjs';

test('automatic memory through an isolated Eve session', async t => {
  const { root, requests, client, env, holdDisconnect, nextRequest, restart } = await startFixture(t, ({ root }) => {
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

  async function queued(owner, correction) {
    const before = requests.length;
    const release = holdDisconnect();
    const signal = AbortSignal.timeout(12000);
    let session, pending;
    try {
      // Wait for the first recall itself. Two send receipts alone cannot prove batching.
      const [, opening] = await Promise.all([
        nextRequest(signal), owner.sessions.create({ message: 'What can I change?', signal }),
      ]);
      session = opening.session;
      const first = await session.send('Send updates weekly.', { turnPolicy: 'queue', signal });
      const second = await session.send(correction, { turnPolicy: 'queue', signal });
      pending = [opening.delivery, first, second];
    } finally {
      release();
    }
    for (const sent of pending) assert.equal((await sent.result({ signal })).outcome, 'handled');

    const { events } = await session.snapshot({ signal });
    const consumed = events.filter(e => e.type === 'delivery.consumed').map(e => e.data);
    assert.deepEqual(consumed.map(d => d.deliveryId), pending.map(d => d.deliveryId));
    assert.deepEqual(consumed.map(d => d.parts.map(p => p.text)), [
      ['What can I change?'], ['Send updates weekly.'], [correction],
    ]);
    const [opening, first, last] = consumed.map(d => d.turnId);
    assert.notEqual(first, opening);
    assert.notEqual(last, opening);
    assert.ok(!events.some(e => e.type === 'model.started'));
    const warnings = readFileSync(join(root, 'eve.log'), 'utf8').split('\n')
      .filter(line => line.includes('hindsight.failed')).map(line => JSON.parse(line))
      .filter(row => row.sessionId === session.id && row.phase === 'recall');
    const queries = requests.slice(before).map(r => r.body.query);
    assert.equal(warnings.length, queries.length);
    const recalls = warnings.map(({ turnId }, i) => [turnId, queries[i]]);
    t.diagnostic('Consumed ' + [opening, first, last].join(', ') + ' · recall ' + JSON.stringify(recalls));
    return { opening, first, last, recalls };
  }

  await t.test('default queue recalls exactly the words each turn consumed', async () => {
    const { opening, first, last, recalls } = await queued(client, 'Only on Mondays.');
    const expected = first === last
      ? [[first, 'Send updates weekly. Only on Mondays.']]
      : [[first, 'Send updates weekly.'], [last, 'Only on Mondays.']];
    assert.deepEqual(recalls, [[opening, 'What can I change?'], ...expected]);
  });

  await t.test('default queue suppresses exactly the turn missing a hook', async () => {
    const { opening, first, last, recalls } = await queued(client, 'Actually, pause updates.');
    const expected = [[opening, 'What can I change?']];
    if (first !== last) expected.push([first, 'Send updates weekly.']);
    assert.deepEqual(recalls, expected);
  });

  // Disable speculative steps on the second disposable server only, so the two
  // queued inputs arrive before the held step completes. Verify grouping explicitly.
  // https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/CHANGELOG.md#L431-L433
  env.WORKFLOW_ALLOW_SPECULATIVE_DECISIONS = '0';
  const comparison = await restart();
  await t.test('queued corrections reach automatic recall together in delivery order', async () => {
    const { opening, first, last, recalls } = await queued(comparison.client, 'Only on Mondays.');
    assert.equal(first, last);
    assert.deepEqual(recalls, [[opening, 'What can I change?'], [first, 'Send updates weekly. Only on Mondays.']]);
  });

  await t.test('missing a queued correction suppresses a partial automatic query', async () => {
    const { opening, first, last, recalls } = await queued(comparison.client, 'Actually, pause updates.');
    assert.equal(first, last);
    assert.deepEqual(recalls, [[opening, 'What can I change?']]);
  });
});

import assert from 'node:assert/strict';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { startFixture } from './fixture.mjs';

const agent = join(import.meta.dirname, '../../agent');

function stageWake({ root }) {
  for (const name of ['channels/schedules.ts', 'lib/prompts/daily-wake-up.md', 'instructions.md', 'skills/maintain-search'])
    cpSync(join(agent, name), join(root, 'agent', name), { recursive: true });
  mkdirSync(join(root, 'agent/schedules'));
  // A native fixed schedule exercises the real channel without a clock, worker or database.
  writeFileSync(join(root, 'agent/schedules/wake.ts'), `
    import { randomUUID } from 'node:crypto';
    import { localDev } from 'eve/channels/auth';
    import { defineSchedule } from 'eve/schedules';
    import channel from '../channels/schedules';
    import task from '../lib/prompts/daily-wake-up.md?raw';

    export default defineSchedule({
      cron: '0 * * * *',
      async run({ to }) {
        const auth = await localDev()(new Request('http://127.0.0.1/'));
        if (!auth) throw new Error('Expected a local development identity.');
        await to(channel, {
          inbox: randomUUID(), notification: { mode: 'dynamic' }, provenance: { source: 'fixed' },
        }).send(task, { auth });
      },
    });
  `);
}

test('Eve delivers the full wake-up twice without automatic personal recall', async t => {
  const { client, requests } = await startFixture(t, stageWake, { development: true });
  const signal = AbortSignal.timeout(12000);
  const message = 'Pause my search until Monday.';
  const { delivery } = await client.sessions.create({ message, signal });
  await delivery.result({ signal });
  assert.deepEqual(requests.map(r => r.body.query), [message]);

  const task = readFileSync(join(agent, 'lib/prompts/daily-wake-up.md'), 'utf8');
  for (let run = 0; run < 2; run++) {
    const response = await client.fetch('/eve/v1/dev/schedules/wake', { method: 'POST', signal });
    assert.equal(response.status, 200);
    const { sessionIds } = await response.json();
    assert.equal(sessionIds.length, 1);
    const events = [];
    for await (const event of client.sessions.attach(sessionIds[0]).stream({ signal })) {
      events.push(event);
      if (event.type === 'turn.settled') break;
    }
    const consumed = events.find(e => e.type === 'delivery.consumed');
    assert.equal(consumed?.data.parts[0].text, task);
    assert.ok(events.some(e => e.type === 'model.requested'));
    assert.equal(events.at(-1).data.outcome, 'cancelled');
    assert.equal(requests.length, 1, 'Only the conversation should reach Hindsight');
  }
});

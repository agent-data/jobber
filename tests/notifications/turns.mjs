import assert from 'node:assert/strict';
import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { startFixture } from '../personal-memory/fixture.mjs';

// Observe real origins and separately evaluate the tool on an intact direct-call
// result. A hook can cancel before inference but cannot drive the model's next step.
function stage({ root, env }) {
  const path = name => join(root, 'agent', name);
  mkdirSync(path('tools'));
  mkdirSync(path('schedules'));
  for (const file of ['channels/schedules.ts', 'tools/notify_user.ts'])
    cpSync(join(import.meta.dirname, '../../agent', file), path(file));
  env.SAVED_RESULT = resolve(process.env.NOTIFICATION_CHECK_RESULT);
  writeFileSync(path('hooks/origin.ts'), `
    import { readFileSync } from 'node:fs';
    import { defineHook } from 'eve/hooks';
    import { isUnattendedSchedule, prepareNotificationRouting } from '../lib/notification-routing';
    import notify from '../tools/notify_user';

    export default defineHook({ events: {
      async 'turn.started'(_event, ctx) {
        ctx.cancel('Observe the source before inference.');
        if (typeof notify.endsTurn !== 'function') throw new Error('Expected conditional completion.');
        const origin = { channel: ctx.channel.kind, schedule: ctx.session.schedule };
        const saved = JSON.parse(readFileSync(process.env.SAVED_RESULT!, 'utf8'));
        if (origin.schedule && origin.channel !== 'channel:schedules') {
          const omitted = await prepareNotificationRouting(ctx);
          const chosen = saved.destination_ref && await prepareNotificationRouting(ctx, saved.destination_ref);
          ctx.emitData('native-routing', {
            missing: omitted.blocker?.code ?? null,
            selected: chosen ? chosen.destinationRef === saved.destination_ref : null,
          });
        }
        ctx.emitData('notification-source', {
          channel: origin.channel, schedule: origin.schedule?.definition ?? null,
          unattended: isUnattendedSchedule(origin),
          directEnds: await notify.endsTurn(saved), delegated: notify.availableInSubagents,
        });
      },
    } });
  `);
  writeFileSync(path('channels/posted.ts'), `
    import { defineChannel, GET } from 'eve/channels';
    export default defineChannel({
      routes: [GET('/eve/v1/posted', async () => new Response('Local reply check'))],
      events: { 'content.completed'(event, ctx) {
        if (event.data.phase === 'reply') console.info(ctx.session.id, event.data.value);
      } },
      async receive({ message, target, ...send }, { from }) {
        return await from(target.inbox).send(message, send);
      },
    });
  `);
  writeFileSync(path('schedules/content.md'), '---\ncron: "0 * * * *"\n---\nCheck for updates.\n');
  for (const channel of ['schedules', 'posted']) {
    writeFileSync(path('schedules/' + channel + '.ts'), `
      import { randomUUID } from 'node:crypto';
      import { localDev } from 'eve/channels/auth';
      import { defineSchedule } from 'eve/schedules';
      import channel from '../channels/${channel}';
      export default defineSchedule({ cron: '0 * * * *', async run({ to }) {
        const auth = await localDev()(new Request('http://127.0.0.1/'));
        if (!auth) throw new Error('Expected a local development identity.');
        await to(channel, {
          inbox: randomUUID(), notification: { mode: 'dynamic' }, provenance: { source: 'fixed' },
        }).send('Check for updates.', { auth });
      } });
    `);
  }
}

test('live and reply-posting channels can continue after a save, silent schedules can finish', async t => {
  const { client } = await startFixture(t, stage, { development: true, memory: false });
  for (const [schedule, channel, unattended] of [
    [null, 'channel:eve', false], ['posted', 'channel:posted', false],
    ['schedules', 'channel:schedules', true], ['content', 'schedule', true],
  ]) {
    const signal = AbortSignal.timeout(12000);
    let session;
    if (schedule) {
      const response = await client.fetch('/eve/v1/dev/schedules/' + schedule, { method: 'POST', signal });
      assert.equal(response.status, 200);
      const { sessionIds } = await response.json();
      assert.equal(sessionIds.length, 1);
      session = client.sessions.attach(sessionIds[0]);
    } else {
      ({ session } = await client.sessions.create({ message: 'Check for updates.', signal }));
    }
    const events = [];
    for await (const event of session.stream({ signal })) {
      events.push(event);
      if (event.type === 'turn.settled') break;
    }
    assert.equal(events.at(-1).data.outcome, 'cancelled');
    assert.ok(!events.some(event => event.type.startsWith('model.')));
    if (schedule === 'posted' || schedule === 'content') {
      const policy = events.find(e => e.type === 'data.emitted' && e.data.kind === 'native-routing')?.data.value;
      assert.equal(policy?.missing, 'destination_selection_required');
      if (policy.selected !== null) assert.equal(policy.selected, true);
    }
    const observed = events.find(e => e.type === 'data.emitted' && e.data.kind === 'notification-source');
    assert.deepEqual(observed?.data.value, { channel, schedule, unattended, directEnds: false, delegated: false });
  }
});

import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { cpSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { calls, emptySessionView, foldEvents, parts, reply } from 'eve/events';
import { buildChannels, generatedChannels } from '../scripts/channel-build.mjs';
import { channelRegistration } from '../scripts/channel-registrations.mjs';
import { startFixture } from './personal-memory/fixture.mjs';

// Add an authenticated loopback input to the isolated copy of each channel.
// Eve supplies its real identity without any provider update or credentials.
function localInput(root, name) {
  const path = join(root, 'agent/channels', name + '.ts');
  renameSync(path, join(root, 'agent/lib', name + '-local.ts'));
  writeFileSync(path, `
    import channel from '../lib/${name}-local';
    import { POST } from 'eve/channels';
    import { localAuthentication } from '../lib/local-auth';
    export default { ...channel, routes: [...channel.routes,
      POST('/eve/v1/local/${name}', async (request, { from }) => {
        const auth = await localAuthentication(request);
        if (!auth) return new Response('Denied', { status: 401 });
        const input = await from('local').send(await request.text(), { auth });
        return Response.json({ session: input.sessionId });
      })] };
  `);
}

test('phone guidance follows each registered Linq line and Telegram bot only', async t => {
  const entries = ['linq', 'telegram', 'telegram'].map(channel => ({
    channel, registration: randomBytes(16).toString('hex'),
  }));
  const phones = ['linq', ...entries.map(item => channelRegistration(item).name)];
  const other = ['eve', 'terminal', 'mcp', 'a2a', 'schedules', 'telegram-jobber-personal'];
  const { client } = await startFixture(t, ({ root }) => {
    const path = file => join(root, 'agent', file);
    for (const file of ['instructions/phone.ts', ...['linq', 'terminal', 'mcp', 'a2a', 'schedules'].map(name => 'channels/' + name + '.ts')])
      cpSync(join(import.meta.dirname, '../agent', file), path(file));
    buildChannels(root, entries, () => {});
    const declarations = phones.slice(1).map(name => path('channels/' + name + '.ts'));
    assert.deepEqual(generatedChannels(root, entries), declarations);
    assert.deepEqual(generatedChannels(root, entries.slice(1)), declarations.slice(1));
    writeFileSync(path('channels/telegram-jobber-personal.ts'), `
      import { defineChannel, GET } from 'eve/channels';
      export default defineChannel({ routes: [GET('/eve/v1/personal', () => new Response('Local'))] });
    `);
    for (const name of [...phones, ...other]) localInput(root, name);
    assert.deepEqual(generatedChannels(root, entries), []);
    writeFileSync(path('hooks/phone.ts'), `
      import { defineHook } from 'eve/hooks';
      import { phoneInstructions } from '../instructions/phone';
      export default defineHook({ events: {
        'turn.started'(_event, ctx) {
          ctx.cancel('Inspect the active conversation before inference.');
          const addition = phoneInstructions(ctx);
          ctx.emitData('phone', { kind: ctx.channel.kind, role: addition?.role ?? null, content: addition?.content ?? null });
        },
      } });
    `);
  }, { memory: false });

  for (const name of [...phones, ...other]) {
    const signal = AbortSignal.timeout(12000);
    const response = await client.fetch('/eve/v1/local/' + name, { method: 'POST', body: 'Compare these roles.', signal });
    assert.equal(response.status, 200);
    const { session } = await response.json();
    let observed;
    for await (const event of client.sessions.attach(session).stream({ signal })) {
      assert.notEqual(event.type, 'model.started');
      if (event.type === 'data.emitted' && event.data.kind === 'phone') observed = event.data.value;
      if (event.type === 'turn.settled') break;
    }
    assert.equal(observed?.kind, 'channel:' + name);
    if (phones.includes(name)) {
      assert.equal(observed.role, 'system', name);
      assert.match(observed.content, /25–50 words/);
      assert.match(observed.content, /Telegram/);
      assert.match(observed.content, /URL in plain text/);
    } else assert.equal(observed.content, null, name);
  }
});

// Replay two complete, non-overlapping, ordinary turns, one with progress and
// one with only a reply. No chat id exists, so Eve fails before any API call.
const narrated = process.env.JOBBER_RETAINED_NARRATED_TURN;
const quiet = process.env.JOBBER_RETAINED_QUIET_TURN;
test('Telegram keeps progress optional and awaits the reply even after progress fails', {
  skip: !(narrated && quiet) && 'Supply private JSONL turns as described in docs/phone-presentation.md.',
}, async t => {
  const { root, client } = await startFixture(t, ({ root, env }) => {
    env.CAPTURES = JSON.stringify([resolve(narrated), resolve(quiet)]);
    writeFileSync(join(root, 'agent/channels/replay.ts'), `
      import { readFileSync } from 'node:fs';
      import { telegramChannel } from 'eve/channels/telegram';
      import { telegramText } from '../lib/telegram-channel';
      export default telegramChannel({ events: {
        async 'turn.started'(_event, ctx) {
          if (ctx.channel.telegram.chatId) throw new Error('Expected an unconnected channel.');
          for (const path of JSON.parse(process.env.CAPTURES!)) {
            for (const line of readFileSync(path, 'utf8').trim().split('\\n')) {
              const event = JSON.parse(line);
              if (event.type !== 'content.completed') continue;
              try { await telegramText(event, ctx); }
              catch (error) {
                if (!String(error).includes('missing chat id')) throw error;
                console.info(JSON.stringify({ event: 'replay.rejection', partId: event.data.partId }));
              }
            }
          }
        },
      } });
    `);
    localInput(root, 'replay');
  }, { memory: false });

  const signal = AbortSignal.timeout(12000);
  const response = await client.fetch('/eve/v1/local/replay', { method: 'POST', body: 'Check the presentation.', signal });
  assert.equal(response.status, 200);
  const { session } = await response.json();
  for await (const event of client.sessions.attach(session).stream({ signal })) {
    assert.notEqual(event.type, 'model.started');
    if (event.type === 'turn.settled') break;
  }

  const records = readFileSync(join(root, 'eve.log'), 'utf8').split('\n')
    .filter(line => line.startsWith('{"event":"telegram.progress.') || line.startsWith('{"event":"replay.rejection"'))
    .map(JSON.parse);
  const expected = [];
  for (const file of [narrated, quiet]) {
    const events = readFileSync(file, 'utf8').trim().split('\n').map(JSON.parse);
    const view = foldEvents(emptySessionView(), events);
    const turns = events.filter(event => event.type === 'turn.settled');
    assert.equal(turns.length, 1);
    assert.ok(calls(view).length > 0);
    const answer = reply(view, turns[0].data.turnId);
    assert.equal(answer.length, 1);
    const texts = parts(view, { kind: 'text' });
    assert.ok(file === narrated ? texts.length > 1 : texts.length === 1);
    for (const text of texts) {
      const event = answer[0].partId === text.partId ? 'replay.rejection' : 'telegram.progress.failed';
      expected.push({ event, partId: text.partId });
    }
  }
  assert.equal(records.length, expected.length);
  for (const [index, record] of records.entries()) {
    assert.equal(record.event, expected[index].event);
    assert.ok(record.partId === expected[index].partId);
    if (record.event === 'telegram.progress.failed') {
      assert.ok(record.sessionId === session);
      assert.deepEqual(Object.keys(record).sort(), ['durationMs', 'errorName', 'event', 'partId', 'sessionId', 'timestamp']);
    }
  }
});

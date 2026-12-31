import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { first, main } from './model-catalog.mjs';
import { startFixture } from './personal-memory/fixture.mjs';

// A real Eve session. Cancel all turns at model.requested, before inference.
// Route identity comes from the active selection, never a normalized model ID.
test('an active Eve turn keeps the direct route after a switch to Gateway', async t => {
  const gateway = { provider: 'gateway', model: first.slug, reasoning: main.reasoning };
  const groq = { provider: 'groq', model: 'openai/gpt-oss-120b', reasoning: main.reasoning };
  const { client } = await startFixture(t, ({ root }) => {
    writeFileSync(join(root, 'agent/hooks/observe.ts'), `
      import { defineHook } from 'eve/hooks';
      import { quickSelection, turnSelection } from '../lib/models';
      import { updateModelSettings } from '../../models/settings.mjs';
      export default defineHook({ events: {
        'model.requested'(_event, ctx) {
          ctx.cancel('Stop before inference.');
          const id = ctx.turn?.id;
          const before = turnSelection(id);
          const saved = updateModelSettings('main', before.provider === 'openai'
            ? ${JSON.stringify(gateway)} : ${JSON.stringify(groq)});
          ctx.emitData('model-switch', { before, saved: saved.effective.main, after: turnSelection(id), quick: quickSelection(id) });
        },
      } });
    `);
  }, { memory: false });
  async function observe(delivery) {
    const events = await Array.fromAsync(delivery.stream({ signal: AbortSignal.timeout(12000) }));
    assert.equal(events.find(event => event.type === 'turn.settled')?.data.outcome, 'cancelled');
    assert.ok(events.some(event => event.type === 'model.requested'));
    assert.ok(!events.some(event => event.type === 'model.started'));
    const result = events.find(event => event.type === 'data.emitted' && event.data.kind === 'model-switch').data.value;
    t.diagnostic(JSON.stringify(result));
    return result;
  }
  const { session, delivery } = await client.sessions.create({ message: 'Check the selected model.' });
  assert.deepEqual(await observe(delivery), { before: main, saved: gateway, after: main, quick: main });
  assert.deepEqual(await observe(await session.send('Check the next turn.')),
    { before: gateway, saved: groq, after: gateway, quick: gateway });
  assert.deepEqual(await observe(await session.send('Check a direct SDK client.')),
    { before: groq, saved: groq, after: groq, quick: groq });
});

test('a failed serving check preserves both turn selections and a saved window skips the next check', async t => {
  const choice = { provider: 'ollama', model: 'gpt-oss:20b', reasoning: main.reasoning };
  const { client, requests } = await startFixture(t, ({ root, env }) => {
    // Reuse the fixture's loopback listener. It records the actual request
    // and drops the connection before supplying any data.
    env.OLLAMA_BASE_URL = env.HINDSIGHT_API_URL + '/v1';
    writeFileSync(join(root, 'agent/hooks/observe.ts'), `
      import { defineHook } from 'eve/hooks';
      import { quickSelection, turnSelection } from '../lib/models';
      import { updateModelSettings } from '../../models/settings.mjs';
      export default defineHook({ events: {
        'model.requested'(_event, ctx) {
          ctx.cancel('Stop before inference.');
          const current = turnSelection(ctx.turn?.id);
          const next = current.provider === 'ollama'
            ? { ...current, modelContextWindowTokens: 4096 }
            : ${JSON.stringify(choice)};
          updateModelSettings('main', next);
          ctx.emitData('selected', { current, quick: quickSelection(ctx.turn?.id) });
        },
      } });
    `);
  }, { memory: false });
  async function observe(delivery, selection) {
    const events = await Array.fromAsync(delivery.stream({ signal: AbortSignal.timeout(12000) }));
    assert.equal(events.find(event => event.type === 'turn.settled')?.data.outcome, 'cancelled');
    assert.ok(!events.some(event => event.type === 'model.started'));
    assert.deepEqual(events.find(event => event.type === 'data.emitted' && event.data.kind === 'selected').data.value,
      { current: selection, quick: selection });
  }
  const { session, delivery } = await client.sessions.create({ message: 'Prepare a local selection.' });
  await observe(delivery, main);
  await observe(await session.send('Check a server with no response.'), choice);
  await observe(await session.send('Check an explicit limit.'), { ...choice, modelContextWindowTokens: 4096 });
  assert.deepEqual(requests, [{ path: '/api/show', body: { model: 'gpt-oss:20b:local' } }]);
});

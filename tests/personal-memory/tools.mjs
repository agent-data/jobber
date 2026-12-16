import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { hindsightMemory } from '@vectorize-io/hindsight-eve';
import { hindsightTools } from '../../agent/lib/hindsight-tools.ts';
import { startFixture } from './fixture.mjs';

function expectWarning(t) {
  const warning = t.mock.method(console, 'warn');
  return (ctx, phase, reason) => {
    const calls = warning.mock.calls;
    assert.equal(calls.length, 1);
    assert.equal(calls[0].arguments.length, 1);
    const { timestamp, ...fields } = JSON.parse(calls[0].arguments[0]);
    assert.ok(Number.isFinite(Date.parse(timestamp)));
    assert.deepEqual(fields, {
      event: 'hindsight.failed', sessionId: ctx.session.id, turnId: ctx.session.turn.id,
      callId: ctx.callId, phase, reason,
    });
  };
}

function observeScope({ root, env }) {
  env.PROBE_SCOPE = join(root, 'scope.json');
  const slot = join(root, 'agent/memory/hindsight.ts');
  renameSync(slot, join(root, 'agent/lib/probe-slot.ts'));
  writeFileSync(slot, `
    import { writeFileSync } from 'node:fs';
    import { defineMemory } from 'eve/memory';
    import slot from '../lib/probe-slot';
    export default defineMemory({ ...slot, provider: {
      ...slot.provider,
      async tools(ctx) {
        const tools = await slot.provider.tools(ctx);
        const { memory, session, channel } = ctx;
        writeFileSync(process.env.PROBE_SCOPE!, JSON.stringify({ memory, session, channel, names: Object.keys(tools) }));
        return tools;
      }
    } });
  `);
  // Direct invocations can't call provider tools. Obtain Eve's own tool identifiers
  // separately, then exercise the public provider with the observed contexts.
  mkdirSync(join(root, 'agent/tools'));
  writeFileSync(join(root, 'agent/tools/identify.ts'), `
    import { defineTool } from 'eve/tools';
    import { z } from 'zod';
    export default defineTool({
      description: 'Return native call identifiers for a no-model test.',
      inputSchema: z.object({}),
      execute(_, { session, callId }) { return { session, callId }; }
    });
  `);
  writeFileSync(join(root, 'agent/channels/identify.ts'), `
    import { defineChannel, POST } from 'eve/channels';
    import { routeAuth } from 'eve/channels/auth';
    import { localAuthentication } from '../lib/local-auth';
    export default defineChannel({ routes: [
      POST('/eve/v1/probe/identify', async (req, { invokeTool }) => {
        const auth = await routeAuth(req, localAuthentication);
        if (auth instanceof Response) return auth;
        return Response.json(await invokeTool('identify', {}, { auth }));
      }),
    ] });
  `);
}

test('deliberate memory through Jobber’s Eve provider', async t => {
  const { client, env, requests, url, holdDisconnect } = await startFixture(t, observeScope);
  const { delivery } = await client.sessions.create({ message: 'Show my search preferences.' });
  const events = await Array.fromAsync(delivery.stream({ signal: AbortSignal.timeout(12000) }));
  assert.ok(events.some(event => event.type === 'model.requested'));
  const { names, ...context } = JSON.parse(readFileSync(env.PROBE_SCOPE, 'utf8'));
  assert.ok(names.includes('reflect'));
  assert.ok(names.includes('recall'), 'The personal memory slot should offer focused recall');
  assert.equal(requests.length, 1, 'Only automatic recall should access Hindsight during setup');
  const call = async () => {
    const response = await client.fetch('/eve/v1/probe/identify', { method: 'POST' });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.outcome, 'completed');
    return { ...result.output, abortSignal: t.signal };
  };
  // Match the isolated server's environment even on hosts with a personal bank override.
  delete process.env.HINDSIGHT_BANK_ID;
  const options = { apiUrl: env.HINDSIGHT_API_URL, apiKey: null };
  const resolve = config => hindsightTools(config, hindsightMemory(config))({ ...context, abortSignal: t.signal });
  const tools = await resolve(options);
  await t.test('focused recall shares the automatic bank and fails visibly on a dropped request', async t => {
    const query = 'Have I paused my search?';
    const tool = tools.recall;
    assert.equal(tool.inputSchema.safeParse({ query: ' ' }).success, false);
    assert.equal(tool.inputSchema.safeParse({ query, bankId: 'other' }).success, false);
    const ctx = await call();
    const check = expectWarning(t);
    await assert.rejects(tool.execute(tool.inputSchema.parse({ query }), ctx), /Personal memory recall failed/);
    check(ctx, 'recall', 'UND_ERR_SOCKET');
    assert.equal(requests.at(-1).path, requests[0].path);
    assert.deepEqual(requests.at(-1).body, { query, budget: 'mid', max_tokens: 1024 });
  });

  await t.test('a timed-out submission stays unconfirmed with a private timeout diagnostic', async t => {
    const { retain } = await resolve({ ...options, timeoutMs: 150 });
    const ctx = await call();
    const check = expectWarning(t);
    const release = holdDisconnect();
    try {
      await assert.rejects(retain.execute({
        discovery: 'A request to show preferences does not authorize a new search.',
        basis: 'The current message only asks to see search preferences.',
      }, ctx), { message: 'Personal memory submission is unconfirmed. Do not retry blindly.' });
    } finally {
      release();
    }
    check(ctx, 'retain', 'timeout');
  });

  await t.test('an interrupted submission keeps its Jobber attribution and one document ID per call', async () => {
    assert.ok(names.includes('retain'), 'The personal memory slot should offer deliberate retention');
    const tool = tools.retain;
    const input = tool.inputSchema.parse({
      discovery: 'A request to show preferences does not authorize a new search.',
      basis: 'The current message only asks to see search preferences.',
    });
    for (const extra of [{ author: 'user' }, { bankId: 'other' }, { document_id: 'other' }, { basis: ' ' }])
      assert.equal(tool.inputSchema.safeParse({ ...input, ...extra }).success, false);
    const submit = async ctx => {
      await assert.rejects(tool.execute(input, ctx), /submission is unconfirmed/);
      const { path, body } = requests.at(-1);
      assert.equal(path, requests[0].path.replace(/\/recall$/, ''));
      assert.equal(body.async, true);
      assert.equal(body.items.length, 1);
      return body.items[0];
    };
    const ctx = await call();
    const first = await submit(ctx);
    assert.ok(first.document_id);
    assert.match(first.content, /^Jobber/);
    assert.ok(first.content.includes(input.discovery) && first.content.includes(input.basis));
    assert.deepEqual(first.metadata, {
      author: 'Jobber', mode: 'conversation', slot: 'hindsight',
      sessionId: ctx.session.id, turnId: ctx.session.turn.id, callId: ctx.callId,
    });
    assert.deepEqual(await submit(ctx), first);
    assert.notEqual((await submit(await call())).document_id, first.document_id);
  });

  await t.test('a misconfigured server cannot expose the private bank path or response through reflection', async t => {
    // The real isolated Eve server has no Hindsight endpoint.
    const { reflect } = await resolve({ ...options, apiUrl: url });
    const ctx = await call();
    const check = expectWarning(t);
    await assert.rejects(reflect.execute({ question: 'What is my search intent?' }, ctx),
      { message: 'Personal memory reflection failed (HTTP 404).' });
    check(ctx, 'reflect', 'HTTP_404');
  });

  await t.test('a configured single-user bank also applies to deliberate tools', async () => {
    const configured = await resolve({ ...options, bankId: 'isolated-owner' });
    await assert.rejects(configured.recall.execute({ query: 'Is my search active?' }, await call()));
    assert.equal(requests.at(-1).path, '/v1/default/banks/isolated-owner/memories/recall');
    await assert.rejects(configured.reflect.execute({ question: 'What are my preferences?' }, await call()));
    assert.equal(requests.at(-1).path, '/v1/default/banks/isolated-owner/reflect');
  });

  await t.test('cancelled calls preserve cancellation and send no request', async t => {
    const warning = t.mock.method(console, 'warn');
    const before = requests.length;
    const abortSignal = AbortSignal.abort();
    const ctx = { ...await call(), abortSignal };
    for (const [tool, input] of [
      [tools.recall, { query: 'Is my search active?' }],
      [tools.reflect, { question: 'What are my preferences?' }],
      [tools.retain, { discovery: 'Verify intent before searching.', basis: 'The user only asked to see preferences.' }],
    ]) await assert.rejects(tool.execute(input, ctx), error => error === abortSignal.reason);
    assert.equal(requests.length, before);
    assert.equal(warning.mock.calls.length, 0);
  });
});

import assert from 'node:assert/strict';
import { cpSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { prepareScheduler, createStorage } from '../scheduling/runtime.mjs';
import { startFixture } from './personal-memory/fixture.mjs';

// Explicitly selected, isolated PostgreSQL only. No clocks, prompts or provider sends.
test('the local terminal creates and reopens only its own active idle Eve session', async t => {
  const database = process.env.PROBE_DATABASE_URL;
  assert.ok(database, 'Set PROBE_DATABASE_URL to an empty disposable PostgreSQL database.');
  await prepareScheduler(database);
  const store = createStorage(database, { applicationName: 'jobber-terminal-check', migrate: false, supervise: false, schedule: false });
  t.after(() => store.close());
  const { client, env, url } = await startFixture(t, ({ root, env }) => {
    env.JOBBER_SCHEDULER_DATABASE_URL = database;
    env.JOBBER_NOTIFICATIONS_CONFIG = JSON.stringify({ destination: null });
    mkdirSync(JSON.parse(readFileSync(join(root, '.jobber-build/config.json'))).workspace, { recursive: true });
    cpSync('agent/sandbox.ts', join(root, 'agent/sandbox.ts'));
    cpSync('agent/channels/terminal.ts', join(root, 'agent/channels/terminal.ts'));
  }, { memory: false });
  const authorization = 'Basic ' + Buffer.from('jobber-local:' + env.JOBBER_CONNECTION_PASSWORD).toString('base64');
  const connect = (sessionId, auth = true) => fetch(url + '/eve/v1/terminal/session', {
    method: 'POST', headers: { 'content-type': 'application/json', ...(auth ? { authorization } : {}) },
    body: JSON.stringify({ sessionId }), signal: AbortSignal.timeout(10000),
  });
  assert.equal((await connect(undefined, false)).status, 401);
  const dispatch = url + '/eve/v1/terminal/deliver';
  assert.equal((await fetch(dispatch, { method: 'POST' })).status, 401);
  assert.equal((await fetch(dispatch, { method: 'POST', headers: { authorization, 'content-type': 'application/json' },
    body: JSON.stringify({}) })).status, 400);
  const opened = await connect();
  assert.equal(opened.status, 200, await opened.clone().text());
  const { id, context } = await opened.json();
  assert.equal(context, 'No model input recorded');
  const tail = await fetch(url + '/eve/v1/session/' + id + '/stream?includeTailIndex=1&startIndex=-1', { headers: { authorization } });
  assert.equal(tail.headers.get('x-eve-stream-tail-index'), '-1');
  await tail.body.cancel();
  const session = client.sessions.attach(id);
  assert.deepEqual((await session.snapshot()).events, []);
  assert.equal((await (await connect(id)).json()).id, id);
  const other = await client.sessions.create();
  assert.equal((await connect(other.session.id)).status, 404);
  const { id: next } = await (await connect()).json();
  assert.notEqual(id, next);
  const usage = await fetch(url + '/eve/v1/terminal/session', {
    method: 'POST', headers: { authorization, 'content-type': 'application/json' },
    body: JSON.stringify({ sessionId: id, usage: true }),
  });
  assert.deepEqual(await usage.json(), { id });
  const destinations = await store.notifications.destinations.list({ terminalOwner: 'jobber-local' });
  assert.deepEqual(destinations.map(d => d.conversation_ref), [next, id]);
  // An empty session can expire before the end receipt's stream settles.
  // Check the public availability decision after admission.
  assert.equal((await session.end()).sessionId, id);
  let closed;
  for (let i = 0; i < 20; i++) {
    await sleep(100);
    closed = await connect(id);
    if (closed.status !== 200) break;
  }
  assert.equal(closed.status, 410, await closed.text());
  assert.deepEqual((await store.notifications.destinations.list({ terminalOwner: 'jobber-local' })).map(d => d.conversation_ref), [next]);
  t.diagnostic(JSON.stringify({ id, next, eventsBeforeEnd: 0, destinations: destinations.length }));
});

test('withdrawing terminal updates preserves authenticated chat and resume', async t => {
  const database = process.env.PROBE_DATABASE_URL;
  assert.ok(database, 'Set PROBE_DATABASE_URL to an empty disposable PostgreSQL database.');
  await prepareScheduler(database);
  const { env, url } = await startFixture(t, ({ root, env }) => {
    env.JOBBER_SCHEDULER_DATABASE_URL = database;
    env.JOBBER_NOTIFICATIONS_CONFIG = JSON.stringify({ destination: null, connections: [] });
    mkdirSync(JSON.parse(readFileSync(join(root, '.jobber-build/config.json'))).workspace, { recursive: true });
    cpSync('agent/sandbox.ts', join(root, 'agent/sandbox.ts'));
    cpSync('agent/channels/terminal.ts', join(root, 'agent/channels/terminal.ts'));
  }, { memory: false, development: true });
  const authorization = 'Basic ' + Buffer.from('jobber-local:' + env.JOBBER_CONNECTION_PASSWORD).toString('base64');
  const response = await fetch(url + '/eve/v1/terminal/session', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization }, body: '{}',
  });
  assert.equal(response.status, 200);
  const { id } = await response.json();
  const resumed = await fetch(url + '/eve/v1/terminal/session', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization }, body: JSON.stringify({ sessionId: id }),
  });
  assert.equal((await resumed.json()).id, id);
  const denied = await fetch(url + '/eve/v1/terminal/deliver', { method: 'POST', headers: { authorization } });
  assert.equal(denied.status, 403);
});

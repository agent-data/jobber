import { buildChannels } from '../scripts/channel-build.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startFixture } from './personal-memory/fixture.mjs';

// Independent local extension declarations exercise the actual factory without
// inventing a verified Telegram identity, Update, token or network response.
test('two unconfigured Telegram routes stay closed, even with Eve global fallback credentials', async t => {
  const registrations = [randomBytes(16).toString('hex'), randomBytes(16).toString('hex')];
  const { client, requests, env } = await startFixture(t, ({root, env}) => {
    env.TELEGRAM_WEBHOOK_SECRET_TOKEN = randomBytes(16).toString('hex');
    buildChannels(root, registrations.map(registration => ({ channel: 'telegram', registration })), () => {});
  }, { memory: false });
  for (const registration of registrations) {
    for (const headers of [{}, { 'X-Telegram-Bot-Api-Secret-Token': env.TELEGRAM_WEBHOOK_SECRET_TOKEN }]) {
      const response = await client.fetch('/eve/v1/telegram/' + registration, { method: 'POST', headers, body: 'Private local check' });
      assert.equal(response.status, 401);
    }
  }
  assert.equal(requests.length, 0);
});

// Run the same route wrapper against local user text and native session handles.
// This establishes Eve's boundary, not Telegram's provider or reply behavior.
test('a replay gets its own Eve admission but consumes the input once per registration', async t => {
  const { client, requests } = await startFixture(t, ({ root }) => {
    for (const name of ['first', 'second'])
      writeFileSync(join(root, 'agent/channels', name + '.ts'), `
        import { defineChannel, POST } from 'eve/channels';
        import { localAuthentication } from '../lib/local-auth';
        import { trackAdmission } from '../lib/telegram-admission';
        export default defineChannel({routes:[POST('/eve/v1/${name}', async (request, args) => {
          const auth = await localAuthentication(request);
          if (!auth) return new Response('Denied', { status: 401 });
          const observed = trackAdmission(args, 'local-replay');
          const delivery = observed.args.from('one').send(await request.text(), {auth});
          observed.args.waitUntil(delivery);
          const admission = await observed.settled();
          const d = await delivery;
          const result = await d.result({signal: AbortSignal.timeout(8000)});
          return Response.json({session: d.sessionId, delivery: d.deliveryId, admission, outcome: result.outcome});
        })]});
      `);
  }, { memory: false });
  const rows = [];
  for (const name of ['first', 'first', 'second']) {
    const response = await client.fetch('/eve/v1/' + name, {method: 'POST', body: 'Compare two job titles.', signal: AbortSignal.timeout(15000)});
    assert.equal(response.status, 200);
    const row = await response.json();
    assert.equal(row.admission.reason, 'admitted');
    assert.equal(row.admission.deliveryId, row.delivery);
    const {events} = await client.sessions.attach(row.session).snapshot({signal: AbortSignal.timeout(4000)});
    assert.equal(events.filter(e => e.type === 'delivery.consumed').length, 1);
    assert.equal(events.some(e => e.type === 'model.started'), false);
    rows.push(row);
  }
  assert.equal(rows[0].session, rows[1].session);
  assert.notEqual(rows[0].session, rows[2].session);
  assert.equal(new Set(rows.map(row => row.delivery)).size, 3);
  assert.equal(rows[1].outcome, 'ignored');
  assert.equal(requests.length, 0);
});

test('Telegram handoff and native Eve stay on loopback even with a conflicting proxy exemption', async () => {
  const { spawnSync } = await import('node:child_process');
  const { createServer } = await import('node:net');
  const { once } = await import('node:events');
  const ports = [createServer(), createServer()];
  const listening = ports.map(server => once(server.listen(0, '127.0.0.1'), 'listening'));
  await Promise.all(listening);
  const [target, proxy] = ports.map(server => server.address().port);
  await Promise.all(ports.map(server => server[Symbol.asyncDispose]()));

  // Both ports are closed. Compare actual connect failures without any
  // Telegram payload, credentials or simulated response.
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import { Client } from 'eve/client';
    import { forwardTelegram } from './scripts/telegram-handoff.mjs';
    const endpoint = new URL('http://127.0.0.1:${target}');
    const refused = error => error.cause?.code === 'ECONNREFUSED' && error.cause.port === ${target};
    await assert.rejects(forwardTelegram(endpoint, undefined, '', AbortSignal.timeout(2000)), refused);
    await import('./scripts/settings.mjs');
    await assert.rejects(new Client({ baseUrl: endpoint.href }).info(), refused);
    assert.ok(process.env.no_proxy.split(',').includes('localhost'));
  `], { encoding: 'utf8', timeout: 8000, env: { PATH: process.env.PATH, JOBBER_HOME: process.env.PROBE_DIRECTORY,
    NODE_USE_ENV_PROXY: '1', HTTP_PROXY: 'http://127.0.0.1:' + proxy, NO_PROXY: '127.0.0.1', no_proxy: 'localhost' } });
  assert.equal(result.status, 0, result.stderr);
});

test('a poller without verified launch inputs exits without contacting Telegram', async () => {
  const { spawnSync } = await import('node:child_process');
  const result = spawnSync(process.execPath, ['scripts/telegram-poller.mjs'], {
    env: { PATH: process.env.PATH }, encoding: 'utf8', timeout: 4000,
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Start the Telegram receiver through Jobber/);
});

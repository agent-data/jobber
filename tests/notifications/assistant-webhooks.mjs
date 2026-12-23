import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import test from 'node:test';
import { Webhook } from 'standardwebhooks';
import { openHermes } from '../../notifications/hermes.mjs';
import { openOpenClawAction } from '../../notifications/openclaw.mjs';

const originals = JSON.parse(readFileSync(process.env.ASSISTANT_RECEIVER_RESULT, 'utf8'));

// Only bind an unused local port from the isolated check. After observing the
// actual request, disconnect without pretending to return a host response.
for (const kind of ['hermes', 'hermes-action', 'openclaw-action']) {
  test(kind + ' sends one authenticated update and preserves uncertainty after response loss', async t => {
    const original = originals.find(item => item.destination.kind === kind);
    const { destination } = original;
    const url = new URL(destination.webhookUrl);
    assert.equal(url.hostname, '127.0.0.1');
    assert.ok(url.port);
    const key = randomBytes(32).toString('hex');
    assert.match(destination.secretEnv, /^JOBBER_(OPENCLAW|HERMES)_/);
    assert.equal(process.env[destination.secretEnv], undefined);
    process.env[destination.secretEnv] = key;
    t.after(() => { delete process.env[destination.secretEnv]; });
    const requests = [];
    const server = createServer(req => {
      const parts = [];
      req.on('data', part => parts.push(part));
      req.on('end', () => {
        requests.push({ path: req.url, method: req.method, headers: req.headers, body: Buffer.concat(parts) });
        req.socket.destroy();
      });
    });
    server.listen(Number(url.port), '127.0.0.1');
    await once(server, 'listening');
    t.after(() => server.close());
    const claw = kind === 'openclaw-action';
    const open = claw ? openOpenClawAction : openHermes;
    const adapter = await open(destination, new AbortController().signal);
    t.after(() => adapter.close());
    const attempt = 'local observation';
    await assert.rejects(adapter.enqueue(original, attempt), error =>
      !error.definitelyUnsent && error.nativeEvidence.stage === 'request' &&
      !JSON.stringify(error.nativeEvidence).includes(key));
    await assert.rejects(adapter.reconcile(original, attempt), /uncertain/);
    assert.equal(requests.length, 1);
    const [{ method, headers, body, path }] = requests;
    assert.equal(method, 'POST');
    assert.equal(path, url.pathname);
    assert.equal(headers['content-type'], 'application/json');
    if (claw) {
      assert.ok(headers.authorization === 'Bearer ' + key);
      assert.equal(headers['idempotency-key'], original.id);
    } else {
      assert.equal(headers['webhook-id'], original.id);
      new Webhook(Buffer.from(key), { format: 'raw' }).verify(body, headers);
    }
    const envelope = JSON.parse(body);
    assert.deepEqual(Object.keys(envelope), ['message']);
    for (const value of [original.message, original.id, original.created_at, JSON.stringify(original.findings)])
      assert.ok(envelope.message.includes(value));
  });
}

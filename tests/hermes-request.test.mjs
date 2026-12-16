import assert from 'node:assert/strict';
import test from 'node:test';
import { hermesRequest } from '../notifications/hermes.mjs';

// Authored caller text and test-only key. Expected signature came from Hermes v1.0.0's
// unchanged _hex_hmac function, pinned in notifications/HERMES.md. No host response is invented.
test('Hermes V2 request signs the exact UTF-8 JSON bytes and retains the original identity', () => {
  const request = hermesRequest('Jobber signing check: café {message}\nOriginal text.', 'authored-notification-id', 'jobber-signing-check', 1796880000);
  assert.equal(request.body, '{"message":"Jobber signing check: café {message}\\nOriginal text."}');
  assert.equal(request.headers['X-Webhook-Signature-V2'], '771fcbcd51bed4f2ebd133991267265d7f30cc6eb02cfcd6c1900668059d421d');
  assert.equal(request.headers['X-Webhook-Timestamp'], '1796880000');
  assert.equal(request.headers['X-Request-ID'], 'authored-notification-id');
  assert.equal(request.headers['Content-Type'], 'application/json');
});

test('a cancelled Hermes delivery stops before native transport opens', async () => {
  const { openHermes } = await import('../notifications/hermes.mjs');
  const controller = new AbortController();
  const reason = new Error('The caller cancelled this transport check.');
  controller.abort(reason);
  await assert.rejects(openHermes({ kind: 'hermes' }, controller.signal), error => error === reason);
});

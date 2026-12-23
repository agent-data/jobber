import assert from 'node:assert/strict';
import test from 'node:test';
import { hermesRequest } from '../notifications/hermes.mjs';

// Test-only caller input. Both secret representations verified by Hermes
// v1.0.8's _validate_svix_signature at the recorded time. See HERMES.md.
test('Hermes signs the exact original ID, Unix time and UTF-8 JSON with both supported key formats', () => {
  for (const key of ['jobber-signing-check-café', 'whsec_am9iYmVyLXNpZ25pbmctY2hlY2stY2Fmw6k=']) {
    const request = hermesRequest('Jobber signing check: café {message}\nOriginal text.', 'authored-notification-id', key, 1798058416);
    assert.equal(request.body, '{"message":"Jobber signing check: café {message}\\nOriginal text."}');
    assert.equal(request.headers['webhook-id'], 'authored-notification-id');
    assert.equal(request.headers['webhook-timestamp'], '1798058416');
    assert.equal(request.headers['webhook-signature'], 'v1,D0MCeFntLuUx2BczQL63YQBBZm3zgj73fZLAMbmSa/0=');
    assert.equal(request.headers['Content-Type'], 'application/json');
  }
});

test('a cancelled Hermes delivery stops before native transport opens', async () => {
  const { openHermes } = await import('../notifications/hermes.mjs');
  const controller = new AbortController();
  const reason = new Error('The caller cancelled this transport check.');
  controller.abort(reason);
  await assert.rejects(openHermes({ kind: 'hermes' }, controller.signal), error => error === reason);
});

test('Hermes refuses effectively blank prefixed signing secrets before submission', () => {
  // Released Hermes verifier cases. See HERMES.md for the pinned source.
  for (const key of ['whsec_', 'whsec_ICAg', 'whsec_AA=='])
    assert.throws(() => hermesRequest('Signing check.', 'authored-notification-id', key, 1798058416), /signing secret/);
});

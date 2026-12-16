import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { openLinq } from '../../notifications/linq.mjs';

// Real retained public-tool original only. No credentials, provider replies or sends.
const capture = process.env.NOTIFICATION_CHECK_LINQ_ORIGINAL;
if (!capture) throw new Error('Supply NOTIFICATION_CHECK_LINQ_ORIGINAL from the verified public notification fixture.');
const saved = JSON.parse(readFileSync(capture, 'utf8'));
const original = saved.selected ?? saved;
assert.equal(original.destination.kind, 'linq');

test('the official Linq sender preserves a pre-submission abort without a provider request', async () => {
  assert.equal(process.env.LINQ_API_KEY, undefined, 'Do not run this no-send check with a real credential.');
  // A local SDK constructor input only; the already-aborted signal precedes fetch.
  process.env.LINQ_API_KEY = 'unused-pre-aborted-check';
  const signal = AbortSignal.abort();
  const connection = await openLinq(original.destination, signal);
  try {
    await assert.rejects(connection.enqueue(original), error => {
      assert.equal(error.definitelyUnsent, true);
      assert.equal(error.nativeEvidence.phase, 'before_request');
      assert.equal(error.nativeEvidence.error.type, 'APIUserAbortError');
      return true;
    });
  } finally {
    delete process.env.LINQ_API_KEY;
    await connection.close();
  }
});

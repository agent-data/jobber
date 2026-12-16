import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import test from 'node:test';
import { request } from './check.mjs';

const path = process.env.NOTIFICATION_CHECK_LINQ_ORIGINAL;
if (!path) throw new Error('Supply the actual verified public-tool capture in NOTIFICATION_CHECK_LINQ_ORIGINAL.');
const captured = JSON.parse(readFileSync(path, 'utf8'));
const priorSubmission = process.env.NOTIFICATION_CHECK_PRIOR_SUBMISSION === '1';
test('Linq credential failure preserves original custody and any earlier submission uncertainty', async () => {
  const read = async id => {
    const result = await request('tools/call', { name: 'get_notification', arguments: { notification_id: id } });
    assert.notEqual(result.isError, true, JSON.stringify(result));
    return result.structuredContent ?? JSON.parse(result.content.find(item => item.type === 'text').text);
  };
  const selected = await read(captured.selected.id);
  for (const field of ['id', 'message', 'findings', 'origin', 'created_at', 'destination', 'destination_ref', 'queue_name', 'queue_job_id'])
    assert.deepEqual(selected[field], captured.selected[field], field);
  assert.equal(selected.delivery, priorSubmission ? 'uncertain' : 'pending');
  assert.deepEqual(selected.host_evidence, []);
  assert.ok(selected.attempts.some(event => event.kind === 'failed' && event.details.definitelyUnsent === !priorSubmission
    && event.details.message.includes('LINQ_API_KEY is missing')));
  assert.deepEqual(await read(captured.unknown.id), captured.unknown);
  if (process.env.NOTIFICATION_CHECK_WORKER_RESULT)
    writeFileSync(process.env.NOTIFICATION_CHECK_WORKER_RESULT, JSON.stringify(selected, null, 2) + '\n');
});

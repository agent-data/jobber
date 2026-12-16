import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { notificationFollowUpContext } from '../../notifications/follow-up.mjs';

// Genuine retained client confirmation qualifies generic factual context, never
// Linq provider acceptance. The caller owns the isolated database and authority.
const path = process.env.NOTIFICATION_CHECK_ACCEPTED_ORIGINAL;
if (!path) throw new Error('Supply a real publicly confirmed original in NOTIFICATION_CHECK_ACCEPTED_ORIGINAL.');
const capture = JSON.parse(readFileSync(path, 'utf8'));
const original = capture.confirmed ?? capture;
assert.equal(original.delivery, 'accepted');
test('follow-up context describes the actual accepted original without claiming user receipt', async () => {
  const input = { destinationRef: original.destination_ref, before: new Date().toISOString(),
    authority: JSON.parse(process.env.JOBBER_NOTIFICATIONS_CONFIG) };
  const context = await notificationFollowUpContext(input);
  assert.equal(context.length, 1);
  assert.ok(context[0].includes(original.id));
  assert.ok(context[0].includes(JSON.stringify(original.message)));
  assert.match(context[0], /client_reported_processing/);
  assert.match(context[0], /does not establish that the user received or read/);
  assert.deepEqual(await notificationFollowUpContext({ ...input, before: new Date(new Date(original.created_at).getTime() - 1).toISOString() }), []);
  await assert.rejects(notificationFollowUpContext({ ...input, authority: { destination: null, linq: null } }));
  if (process.env.NOTIFICATION_CHECK_CONTEXT_RESULT)
    writeFileSync(process.env.NOTIFICATION_CHECK_CONTEXT_RESULT, JSON.stringify({ context, sourceOriginal: original }, null, 2) + '\n');
});

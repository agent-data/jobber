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
  const cutoff = alert => new Date(Date.parse(alert.created_at) - 1).toISOString();
  if (original.destination.kind === 'telegram') {
    // Supply two genuine accepted originals from this same paired topic.
    const earlier = JSON.parse(readFileSync(process.env.NOTIFICATION_CHECK_EARLIER_TELEGRAM, 'utf8'));
    assert.equal(earlier.delivery, 'accepted');
    assert.equal(earlier.destination_ref, original.destination_ref);
    assert.ok(Date.parse(earlier.created_at) < Date.parse(original.created_at));
    for (const alert of [original, earlier]) {
      const parts = alert.attempts.filter(event => event.kind === 'telegram_part');
      assert.ok(parts.length);
      for (const { details } of parts) {
        const reply = { ...input, telegramMessageId: details.messageId };
        const [matched] = await notificationFollowUpContext(reply);
        assert.deepEqual(await notificationFollowUpContext({ ...reply, before: cutoff(alert) }), []);
        assert.ok(matched.includes(alert.id));
        assert.ok(matched.includes(JSON.stringify(alert.findings)));
      }
    }
  } else {
    assert.match(context[0], /client_reported_processing/);
    assert.deepEqual(await notificationFollowUpContext({ ...input, before: cutoff(original) }), []);
  }
  assert.match(context[0], /does not establish that the user received or read/);
  await assert.rejects(notificationFollowUpContext({ ...input, authority: { destination: null, linq: null } }));
  if (process.env.NOTIFICATION_CHECK_CONTEXT_RESULT)
    writeFileSync(process.env.NOTIFICATION_CHECK_CONTEXT_RESULT, JSON.stringify({ context, sourceOriginal: original }, null, 2) + '\n');
});

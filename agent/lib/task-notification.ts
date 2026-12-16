import { z } from 'zod';
import { config } from './config';
import { destinationReference, notificationDestination } from '../../notifications/destination.mjs';
import { readNotificationPreferences, missingPreferences } from '../../notifications/preferences.mjs';
import { validateNotificationDestination } from '../../scheduling/runtime.mjs';

export const notificationSetting = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('dynamic') }),
  z.object({ mode: z.literal('specific'), destination_ref: z.string().min(1) }),
]);
export type NotificationSetting = z.infer<typeof notificationSetting>;
export const taskInput = z.object({
  task: z.string().describe('The task to reassess and perform using current context when it is due.'),
  notification: notificationSetting.default({ mode: 'dynamic' }).describe('Choose dynamically for each update unless the user specifies an established destination.'),
});
export async function prepareTaskNotification(notification: NotificationSetting) {
  if (notification.mode === 'specific') {
    try { await validateNotificationDestination(notification.destination_ref); }
    catch (error) { throw new Error('This task destination is not currently established. Inspect list_notification_destinations, select an authorized reference, and retry the task change.', { cause: error }); }
  }
  else {
    const preferences = await readNotificationPreferences(config.workspace);
    if (!preferences.available) throw new Error(missingPreferences(preferences.path).message);
  }
  return notification;
}
// Pre-policy task-only payloads used the explicitly configured singleton. Preserve
// that recipient at execution without rewriting saved tasks. See NOTIFICATION-POLICY.
export function readTaskPayload(payload: unknown) {
  const saved = z.object({ task: z.string(), notification: notificationSetting.optional() }).parse(payload);
  const legacyDestination = notificationDestination(config.notifications.destination);
  return { task: saved.task, notification: saved.notification ?? (legacyDestination
    ? { mode: 'specific' as const, destination_ref: destinationReference(legacyDestination) }
    : { mode: 'dynamic' as const }) };
}

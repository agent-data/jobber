import { z } from 'zod';
import type { ScheduleScopeContext } from 'eve/schedules';
import { jobberIdentity, localOwner, localUsername } from './local-auth';
import { channelRegistration } from '../../scripts/channel-registrations.mjs';
import { destinationReference, linqConnections, runtimeNotifications } from '../../notifications/destination.mjs';
import { config } from './config';
import { readNotificationPreferences, missingPreferences } from '../../notifications/preferences.mjs';
import { listNotificationDestinations, validateNotificationDestination } from '../../scheduling/runtime.mjs';

export const notificationSetting = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('dynamic') }),
  z.object({ mode: z.literal('specific'), destination_ref: z.string().min(1) }),
]);
export type NotificationSetting = z.infer<typeof notificationSetting>;
export const taskInput = z.object({
  task: z.string().describe('The task to reassess and perform using current context when it is due.'),
  notification: z.discriminatedUnion('mode', [...notificationSetting.options, z.object({ mode: z.literal('here') })])
    .default({ mode: 'dynamic' }).describe('Use here only when the user asks for this conversation. Otherwise choose dynamically or specify an established destination.'),
});
export const taskOrigin = z.object({
  channel: z.enum(['terminal', 'linq', 'telegram']),
  destination_ref: z.string().regex(/^destination:[a-f0-9]{64}$/).optional(),
});
export type TaskOrigin = z.infer<typeof taskOrigin>;
export type ConversationContext = Pick<ScheduleScopeContext, 'session' | 'channel'>;

// A channel can identify a candidate. Only a current binding grants delivery.
// https://eve.dev/docs/dynamic-schedules#prepare-payloads-and-destinations
export function conversationOrigin({ session, channel }: ConversationContext): TaskOrigin | undefined {
  if (session.schedule) return;
  const caller = session.auth.current;
  if (!caller || !jobberIdentity(caller)) return;
  if (channel.kind === 'channel:eve' && localOwner(caller) && caller.attributes.terminal === 'interactive')
    return { channel: 'terminal', destination_ref: destinationReference({ kind: 'terminal', ownerId: localUsername, sessionId: session.id }) };

  // The registered channel selects the receiving line. A Chat SDK thread
  // ID by itself says nothing about a DM. See NOTIFICATION-POLICY.md.
  const { kind, metadata } = channel;
  if (caller.authenticator === 'linq-message' && caller.subject && metadata.adapterName === 'linq') {
    const entry = linqConnections(runtimeNotifications()).find(({ registration }) =>
      kind === (registration ? 'channel:' + channelRegistration({ channel: 'linq', registration }).name : 'channel:linq'));
    if (!entry) return;
    const thread = metadata.threadId;
    if (entry.updates === false || metadata.isDM !== true || typeof thread !== 'string' || !thread.startsWith('linq:') || !thread.slice(5))
      return { channel: 'linq' };
    return { channel: 'linq', destination_ref: destinationReference({
      kind: 'linq', ownerId: caller.subject, line: entry.linq.line, chatId: thread.slice(5),
    }) };
  }

  // Native Telegram channel metadata omits the topic. Admission records
  // the bot and normalized thread on the current sender, including callbacks.
  if (caller.authenticator === 'telegram-webhook') {
    const { jobberRegistration: registration, jobberConnectionId: connectionId, jobberBotId: botId,
      jobberThreadId: threadId, user_id: ownerId, chat_id: chatId, chat_type: chatType } = caller.attributes;
    if (typeof registration !== 'string' || kind !== 'channel:' + channelRegistration({ channel: 'telegram', registration }).name) return;
    if (chatType !== 'private' || metadata.chatType !== 'private' || typeof chatId !== 'string' || metadata.chatId !== chatId ||
        typeof ownerId !== 'string' || caller.principalId !== 'telegram:' + ownerId || metadata.triggeringUserId !== ownerId ||
        typeof connectionId !== 'string' || typeof botId !== 'string' || threadId !== undefined && typeof threadId !== 'string')
      return { channel: 'telegram' };
    return { channel: 'telegram', destination_ref: destinationReference({
      kind: 'telegram', registration, connectionId, botId, ownerId, chatId, threadId,
    }) };
  }
}

export class MissingNotificationPreferences extends Error {
  readonly code = 'missing_preferences';
  constructor(readonly path: string) {
    super(missingPreferences(path).message);
  }
}
export async function prepareTaskNotification(input: z.infer<typeof taskInput>, context: ConversationContext) {
  const { task, notification } = input;
  const origin = conversationOrigin(context);
  if (origin?.destination_ref && !(await listNotificationDestinations()).some(row => row.destination_ref === origin.destination_ref))
    delete origin.destination_ref;
  if (notification.mode === 'here') {
    const ref = origin?.destination_ref;
    if (!ref)
      throw new Error('This conversation has no verified update destination. Ask the owner to choose an established destination or finish setup.');
    return { task, origin, notification: { mode: 'specific' as const, destination_ref: ref } };
  }
  if (notification.mode === 'specific') {
    try { await validateNotificationDestination(notification.destination_ref); }
    catch (error) { throw new Error('This task destination is not currently established. Inspect list_notification_destinations, select an authorized reference, and retry the task change.', { cause: error }); }
  }
  else {
    const preferences = await readNotificationPreferences(config.workspace);
    if (!preferences.available) throw new MissingNotificationPreferences(preferences.path);
  }
  return { task, notification, ...(origin && { origin }) };
}
// Pre-policy task-only payloads used the explicitly configured singleton. Preserve
// that recipient at execution without rewriting saved tasks. See NOTIFICATION-POLICY.
export function readTaskPayload(payload: unknown) {
  const saved = z.object({ task: z.string(), notification: notificationSetting.optional(), origin: taskOrigin.optional() }).parse(payload);
  const legacyDestination = config.notifications.legacyRef;
  return { task: saved.task, origin: saved.origin, notification: saved.notification ?? (legacyDestination
    ? { mode: 'specific' as const, destination_ref: legacyDestination }
    : { mode: 'dynamic' as const }) };
}

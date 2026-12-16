import { createHash } from 'node:crypto';
import type { SessionAuthContext } from 'eve/context';
import { defaultLinqAuth, type LinqChannelConfig } from 'eve/channels/linq';
import type { ScheduleAuthResult, SchedulePrincipalReference } from 'eve/schedules';
import { config } from './config';
import { observeLinqDestination } from '../../scheduling/runtime.mjs';
import { notificationFollowUpContext } from '../../notifications/follow-up.mjs';

type LinqEnrollment = { ownerId: string; line: string };

// Enrollment follows the existing built-settings lifecycle. See docs/linq.md.
function enrollment(): LinqEnrollment | null {
  return config.linq ?? null;
}

// Eve's native principal identifies the sender, but omits the receiving line.
function enrollmentBinding(owner: LinqEnrollment) {
  return createHash('sha256').update(JSON.stringify([owner.ownerId, owner.line])).digest('hex');
}

export function enrolledHeartbeatOwner(caller: SessionAuthContext | null) {
  const owner = enrollment();
  return owner !== null && caller?.principalType === 'user' && caller.authenticator === 'linq-message'
    && caller.issuer === 'linq' && caller.principalId === `linq:${owner.ownerId}` && caller.subject === owner.ownerId
    && caller.attributes.jobberEnrollment === enrollmentBinding(owner);
}

export const authorizeLinqMessage: NonNullable<LinqChannelConfig['onMessage']> = async ({ thread }, message) => {
  const before = new Date().toISOString();
  // Eve drops null before session admission. Record the owning decision here once.
  // Native IDs correlate the rejection without logging the sender or content. See docs/linq.md.
  const deny = (reason: string) => {
    console.warn(JSON.stringify({ event: 'linq.message.denied', timestamp: new Date().toISOString(),
      messageId: message.id, threadId: thread.id, reason }));
    return null;
  };
  const owner = enrollment();
  if (!owner) return deny('enrollment_disabled');
  if (!thread.isDM) return deny('direct_conversation_unconfirmed');
  if (message.author.isBot) return deny('bot_sender');
  if (message.author.isMe) return deny('self_sender');
  if (message.author.userId !== owner.ownerId) return deny('sender_not_enrolled');
  // The native adapter retains event.data in raw. Missing line identity fails closed.
  const raw = message.raw as { chat?: { id?: unknown; owner_handle?: { handle?: unknown } | null } } | null;
  const line = raw?.chat?.owner_handle?.handle;
  if (line !== owner.line) return deny(line == null ? 'line_identity_missing' : 'line_not_enrolled');
  const chatId = raw?.chat?.id;
  if (typeof chatId !== 'string' || !chatId) return deny('conversation_identity_missing');
  const sender = defaultLinqAuth(message);
  const auth = { ...sender, attributes: { ...sender.attributes, jobberEnrollment: enrollmentBinding(owner) } };
  const authority = { destination: null, linq: owner };
  let stage = 'binding';
  try {
    const destinationRef = await observeLinqDestination({ destination: { kind: 'linq' as const, ...owner, chatId },
      authority, source: 'admitted_inbound', observedAt: message.metadata.dateSent.toISOString(), messageId: message.id });
    stage = 'context';
    const context = await notificationFollowUpContext({ destinationRef, before, authority });
    return { auth, context };
  } catch (error) {
    // Notification enrichment is not admission authority. Preserve ordinary Eve
    // conversations during an outbox outage; native quoted/failure context stays native.
    const failure = error as { name?: unknown; code?: unknown } | null;
    console.warn(JSON.stringify({ event: 'linq.notification_context.unavailable', timestamp: new Date().toISOString(),
      messageId: message.id, threadId: thread.id, stage,
      errorName: typeof failure?.name === 'string' ? failure.name : typeof error,
      code: typeof failure?.code === 'string' ? failure.code : undefined }));
    return { auth };
  }
};

// Eve stores identity, then resolves authority on each scheduled attempt.
// Preserve its Linq provenance instead of substituting the local HTTP identity.
export function currentLinqScheduleCreator(principal: SchedulePrincipalReference): ScheduleAuthResult {
  const owner = enrollment();
  if (!owner || principal.type !== 'user' || principal.authenticator !== 'linq-message' || principal.issuer !== 'linq'
      || principal.subject !== owner.ownerId || principal.principalId !== `linq:${owner.ownerId}`) return null;
  return { attributes: {} };
}

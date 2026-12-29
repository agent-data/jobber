import { hash } from 'node:crypto';
import type { MessageEventV2 } from '@linqapp/sdk/resources/webhooks';
import { defaultLinqAuth, type LinqChannelConfig } from 'eve/channels/linq';
import { linqRuntimeKeys, runtimeNotifications, type LinqConnection } from '../../notifications/destination.mjs';
import { linqClient, matchingChats } from '../../notifications/linq-chats.mjs';
import { observeLinqDestination, selectedLinqChat } from '../../scheduling/runtime.mjs';
import { notificationFollowUpContext } from '../../notifications/follow-up.mjs';
import { requiredEnvironment } from './config';

// Eve verifies the webhook and dispatches under its real author. The selected
// DM scopes proactive updates and their context only. See docs/linq.md.
export function authorizeLinqMessage(entry?: LinqConnection): NonNullable<LinqChannelConfig['onMessage']> {
  return async ({ thread }, message) => {
    const before = new Date().toISOString();
    const warn = (reason: string, error?: unknown) => {
      const failure = error as { status?: unknown; code?: unknown } | undefined;
      console.warn(JSON.stringify({ event: 'linq.message', at: before, connection: entry?.id,
        messageId: message.id, threadId: thread.id, reason,
        status: typeof failure?.status === 'number' ? failure.status : undefined,
        errorName: error instanceof Error ? error.name : undefined,
        code: typeof failure?.code === 'string' || typeof failure?.code === 'number' ? failure.code : undefined }));
    };
    const raw = message.raw as MessageEventV2;
    const chatId = raw?.chat?.id;
    if (!entry || !chatId) { warn('connection_or_chat_missing'); return null; }
    const { registration, linq } = entry;
    const { key } = linqRuntimeKeys(registration);
    const client = () => linqClient(requiredEnvironment(key));
    const auth = defaultLinqAuth(message);
    let line = raw.chat.owner_handle?.handle;
    if (!line) {
      // Portable webhooks can cover more lines than the owner selected.
      try {
        const detail = await client().chats.retrieve(chatId);
        if (detail.id === chatId) line = detail.handles.find(handle => handle.is_me)?.handle;
      } catch (error) { warn('receiving_line_lookup_failed', error); }
    }
    if (line !== linq.line) {
      if (!line && linq.manual === false) return { auth }; // Managed subscription has an exact number filter.
      warn(line ? 'different_receiving_line' : 'receiving_line_unconfirmed');
      return null;
    }
    if (entry.updates === false || !thread.isDM || raw.chat.is_group === true || message.author.isMe || message.author.isBot) return { auth };
    const ownerId = message.author.userId;
    if (!ownerId || ownerId === 'unknown' || linq.ownerId && ownerId !== linq.ownerId ||
        linq.chatId && linq.chatId !== chatId) return { auth };
    let stage = 'selection';
    try {
      if (linq.pendingId) {
        // A first text can complete setup while this build is running. Reuse
        // the exact binding on later turns without scanning provider chats.
        const bound = await selectedLinqChat(linq.pendingId);
        if (bound) {
          if (bound.ownerId !== ownerId || bound.chatId !== chatId) return { auth };
        } else {
          const phone = raw.sender_handle?.handle;
          if (raw.reconciled_at || !phone || hash('sha256', phone) !== process.env['JOBBER_LINQ_PENDING_' + linq.pendingId])
            return { auth };
          const api = client();
          const chats = await matchingChats(api.chats.listChats({ from: line, to: phone }), { line, phone },
            { retrieve: id => api.chats.retrieve(id) });
          if (chats.length !== 1 || chats[0].ownerId !== ownerId || chats[0].chatId !== chatId) {
            warn('direct_chat_selection_required');
            return { auth };
          }
        }
      }
      const authority = runtimeNotifications();
      stage = 'binding';
      const destinationRef = await observeLinqDestination({
        destination: { kind: 'linq', line, ownerId, chatId }, authority,
        source: 'verified_inbound', pendingId: linq.pendingId, observedAt: before, messageId: message.id, protocol: raw.service,
      });
      stage = 'context';
      return { auth, context: await notificationFollowUpContext({ destinationRef, before, authority }) };
    } catch (error) {
      warn(stage + '_unavailable', error);
      return { auth };
    }
  };
}

import { linqChannel } from 'eve/channels/linq';
import { isNotImplemented } from 'eve/channels/chat-sdk';
import { callLabel, showsActivity } from 'eve/events';
import { config, requiredEnvironment } from './config';
import { linqConnections, linqRuntimeKeys, type NotificationAuthority } from '../../notifications/destination.mjs';
import { channelRegistration } from '../../scripts/channel-registrations.mjs';
import { authorizeLinqMessage } from './linq-auth';

// Native direct verification remains active for local listener forwarding.
// Lazy credentials keep ordinary local/MCP use independent of phone setup.
export function jobberLinq(registration?: string) {
  const route = registration ? channelRegistration({ channel: 'linq', registration }).route : '/eve/v1/linq';
  const entry = linqConnections(config as Partial<NotificationAuthority>).find(item => item.registration === registration);
  const { key, secret } = linqRuntimeKeys(registration);
  return linqChannel({
    route,
    credentials: {
      apiKey: () => {
        if (!entry) throw new Error('This Linq connection is disabled.');
        return requiredEnvironment(key);
      },
      signingSecret: () => requiredEnvironment(secret),
    },
    onMessage: authorizeLinqMessage(entry),
    events: {
      async 'call.requested'({ data }, { channel, session, waitUntil }) {
        // This replaces one native handler. Preserve its ownership, buffer cleanup,
        // and typing behavior; all reply handlers remain native. See docs/phone-presentation.md.
        if ('callId' in data.owner) return;
        const buffered = channel.state.pendingToolCallMessage;
        channel.state.pendingToolCallMessage = null;
        // Native completed narration retains its first nonempty physical line.
        const progress = typeof buffered === 'string' && buffered ? buffered : undefined;
        const label = showsActivity(data.capability) ? callLabel(data) : undefined;
        const thread = channel.thread;
        if (thread && progress !== undefined) {
          const identity = { sessionId: session.id, callId: data.callId, threadId: thread.id };
          const startedAt = Date.now();
          // Optional native background work can finish after the answer. Capture
          // identity now, and never change channel state after background settlement.
          waitUntil((async () => {
            try {
              const sent = await thread.post({ markdown: progress });
              console.info(JSON.stringify({ event: 'linq.progress.posted', timestamp: new Date().toISOString(),
                ...identity, messageId: sent.id, durationMs: Date.now() - startedAt }));
            } catch (error) {
              // SDK errors can contain response bodies and nested causes. Retain
              // diagnostic scalars only, once at this optional-send boundary.
              const failure = error as { status?: unknown; code?: unknown } | null;
              console.warn(JSON.stringify({ event: 'linq.progress.failed', timestamp: new Date().toISOString(),
                ...identity, durationMs: Date.now() - startedAt,
                errorName: error instanceof Error ? error.name : typeof error,
                status: typeof failure?.status === 'number' ? failure.status : undefined,
                code: typeof failure?.code === 'number' ? failure.code : undefined }));
            }
          })());
        }
        // Public labels remain a native typing fallback only, never a posted message.
        const status = progress ?? (label === undefined ? undefined : `${label}...`);
        if (thread && status) {
          try {
            // Retain Eve's existing 80-character typing-status limit. Linq itself
            // ignores status text and clears typing when any message is sent.
            await thread.startTyping(status.length <= 80 ? status : `${status.slice(0, 79)}…`);
          } catch (error) {
            if (!isNotImplemented(error)) throw error;
          }
        }
      },
    },
  });
}

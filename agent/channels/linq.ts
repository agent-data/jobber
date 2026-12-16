import { linqChannel } from 'eve/channels/linq';
import { isNotImplemented } from 'eve/channels/chat-sdk';
import { callLabel, showsActivity } from 'eve/events';
import { requiredEnvironment } from '../lib/config';
import { authorizeLinqMessage } from '../lib/linq-auth';

// Native direct verification remains active for local listener forwarding.
// Lazy credentials keep ordinary local/MCP use independent of phone setup.
export default linqChannel({
  credentials: {
    apiKey: () => requiredEnvironment('LINQ_API_KEY'),
    signingSecret: () => requiredEnvironment('LINQ_WEBHOOK_SECRET'),
  },
  onMessage: authorizeLinqMessage,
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

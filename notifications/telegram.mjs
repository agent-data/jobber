import { telegramRuntimeKeys } from './destination.mjs';
import { identifyBot, telegramRequest } from './telegram-api.mjs';

// Literal text, no parse mode or turn. Keep even the whitespace at each
// boundary. String iteration preserves surrogate pairs. See docs/telegram.md.
function* messages(text) {
  let chunk = '';
  for (const point of text) {
    if (chunk.length + point.length > 4096) {
      yield chunk;
      chunk = '';
    }
    chunk += point;
  }
  if (chunk) yield chunk;
}

export async function openTelegram(destination, signal, store) {
  const token = process.env[telegramRuntimeKeys(destination.registration).token];
  const deadline = () => AbortSignal.any([signal, AbortSignal.timeout(15000)]);
  return {
    async boundary() {
      signal.throwIfAborted();
      const actual = await identifyBot(token, deadline());
      if (destination.botId !== actual.botId)
        throw new Error('The Telegram credential identifies a different bot. Repair this connection before delivery.');
      return { kind: 'telegram', registration: destination.registration };
    },
    async enqueue(original, attemptId) {
      let count = 0;
      for (const text of messages(original.message)) {
        let result;
        try {
          result = await telegramRequest(token, 'sendMessage', {
            chat_id: destination.chatId, message_thread_id: destination.threadId ? Number(destination.threadId) : undefined,
            text,
          }, deadline());
        } catch (error) {
          error.definitelyUnsent = !count && error.rejected === true;
          error.nativeEvidence = { confirmedParts: count, status: error.status, retryAfter: error.retryAfter };
          throw error;
        }
        // A scheduled (zero) ID is not a usable message receipt.
        // https://core.telegram.org/bots/api#message
        if (String(result.chat?.id) !== destination.chatId || String(result.from?.id) !== destination.botId ||
            (destination.threadId && String(result.message_thread_id) !== destination.threadId) ||
            !Number.isSafeInteger(result.message_id) || result.message_id < 1)
          throw new Error('Unverified Telegram message receipt. Check the private chat before retrying.');
        await store.telegramPart(original.id, attemptId, {
          part: ++count, messageId: result.message_id, chatId: result.chat.id,
          botId: result.from.id, threadId: result.message_thread_id, date: result.date,
        });
      }
      if (!count) throw new Error('No Telegram text was submitted.');
      return { kind: 'provider_messages_created', adapter: 'telegram', confirmedParts: count };
    },
    async reconcile(original, attemptId) {
      // sendMessage has no general idempotency key. Count only this attempt's
      // retained successful receipts. Never submit again on an ambiguous retry.
      // https://eve.dev/docs/patterns/durable-cross-channel-notifications#handle-ambiguous-delivery
      let parts = 0;
      for (const _ of messages(original.message)) parts++;
      if (!parts || await store.telegramParts(attemptId) !== parts)
        throw new Error('Telegram delivery remains uncertain. Inspect the retained parts and the private chat. Nothing was resent.');
      return [{ kind: 'provider_messages_created', adapter: 'telegram', confirmedParts: parts }];
    },
    async close() {},
  };
}

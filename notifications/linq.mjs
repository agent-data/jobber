import { LinqAPIV3 } from '@linqapp/sdk';

function failure(message, nativeEvidence, definitelyUnsent = false) {
  // pg-boss also serializes propagated errors. Keep the SDK cause only as the
  // deliberate scalar projection below, never as a nested runtime/HTTP object.
  return Object.assign(new Error(message), { nativeEvidence, definitelyUnsent });
}

/** Official existing-chat send; custody/recovery stay in the shared worker. See LINQ.md. */
export async function openLinq(destination, signal) {
  const apiKey = process.env.LINQ_API_KEY;
  if (!apiKey) throw new Error('LINQ_API_KEY is missing. Restore the existing Linq credential before notification delivery.');
  // Match Eve's SDK defaults: no retry/timeout overrides or independent transport.
  const client = new LinqAPIV3({ apiKey });
  async function send(original) {
    const preAborted = signal.aborted;
    let receipt;
    try {
      receipt = await client.chats.messages.send(destination.chatId, {
        message: { parts: [{ type: 'text', value: original.message }], idempotency_key: original.id },
      }, { signal });
    } catch (error) {
      // An abort after submission, or the final error after SDK retries, cannot
      // establish non-acceptance. Never retain SDK clients, headers or log_* IDs.
      const definitelyUnsent = preAborted && error instanceof LinqAPIV3.APIUserAbortError;
      const details = { name: error.name, type: error.constructor.name, message: error.message };
      for (const key of ['status', 'code', 'doc_url', 'retry_after'])
        if (typeof error[key] === 'string' || typeof error[key] === 'number') details[key] = error[key];
      throw failure(definitelyUnsent ? 'Linq notification was aborted before submission.'
        : 'Linq returned no verified acceptance. Inspect this attempt; delivery remains uncertain.',
      { phase: definitelyUnsent ? 'before_request' : 'request', error: details }, definitelyUnsent);
    }
    // Keep actual provider data once in the existing attempt evidence. HTTP success
    // alone is not acceptance, device delivery, or reading.
    if (receipt?.chat_id !== destination.chatId || !receipt?.message?.id || !receipt.message.delivery_status)
      throw failure('Linq returned an incomplete or different-chat receipt. Delivery remains uncertain.',
        { phase: 'receipt_unverified', receipt });
    if (receipt.message.delivery_status === 'failed')
      throw failure('Linq reported failed delivery. Inspect the retained provider receipt; this original is not accepted.',
        { phase: 'provider_delivery_failed', receipt });
    return { kind: 'provider_message_created', adapter: 'linq', idempotencyKey: original.id, receipt };
  }
  return {
    async boundary() { signal.throwIfAborted(); return { kind: 'linq', chatId: destination.chatId }; },
    enqueue: send,
    async reconcile(original) {
      // Repeating this exact original/key returns the first result; it does not
      // create a new logical send. A deleted/expired original's 404 stays uncertain.
      return [await send(original)];
    },
    async close() {},
  };
}

import { createStorage } from '../scheduling/runtime.mjs';

// Native history can qualify an existing direct conversation before forwarding.
// See docs/linq.md for the handle mapping and the limits of a single message page.
export async function verifyLinqHistory(chats, messagesFor, { phone, line, text, startedAt }) {
  let direct;
  for await (const chat of chats) {
    if (chat.is_group !== false) continue;
    if (direct || !chat.id || chat.handles.length !== 2) return null;
    const owner = chat.handles.find(h => h.is_me === false && h.handle === phone && h.status === 'active');
    const receiving = chat.handles.find(h => h.is_me === true && h.handle === line && h.status === 'active');
    if (!owner || !receiving || phone === line) return null;
    direct = { chatId: chat.id, ownerId: owner.id || owner.handle };
  }
  if (!direct) return null;
  const { ownerId, chatId } = direct;
  const messages = await messagesFor(chatId);
  const inbound = messages.find(m => m.id && m.chat_id === chatId && m.service === 'iMessage'
    && m.is_from_me === false && m.from_handle?.is_me === false && m.from_handle.handle === phone
    && (m.from_handle.id || m.from_handle.handle) === ownerId
    && Date.parse(m.created_at) >= Date.parse(startedAt)
    && m.parts.length === 1 && m.parts[0].type === 'text' && m.parts[0].value === text);
  if (!inbound) return null;

  return { ...direct, line, observedAt: inbound.created_at, isGroup: false, ownerPhoneMatches: true,
    ownerIsMe: false, receivingLineIsMe: true, inboundMessages: [{ id: inbound.id, chatId,
      senderHandleId: ownerId, isFromMe: inbound.is_from_me, senderIsMe: inbound.from_handle.is_me, service: inbound.service }] };
}

// Use the same trusted importer for guided setup and operator-provided evidence.
// Resolve through the normal delivery boundary before enabling scheduled work.
export async function bindLinqSetup(uri, proof, authority) {
  const store = createStorage(uri, {
    applicationName: 'jobber-verified-linq-setup', schedule: false, supervise: false, migrate: false,
  });
  try {
    const destinations = store.notifications.destinations;
    const ref = await destinations.recordLinqSetup(proof, authority);
    const bound = await destinations.resolve(ref, authority);
    if (bound?.kind !== 'linq' || bound.chatId !== proof.chatId ||
        bound.ownerId !== proof.ownerId || bound.line !== proof.line)
      throw new Error('The saved Linq destination differs from the verified conversation. Check enrollment before starting.');
    return ref;
  } finally { await store.close(); }
}

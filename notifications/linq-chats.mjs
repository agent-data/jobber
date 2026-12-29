import { LinqAPIV3 } from '@linqapp/sdk';

// The SDK reads headers even with explicit options. Do not let a shell override
// a selected account. https://github.com/linq-team/linq-node/blob/46ce772d95dad79c5b161abba2ab67e4c6529cfc/src/client.ts#L303-L357
export function linqClient(apiKey) {
  if (!apiKey?.trim()) throw new Error('Set the selected Linq API key privately.');
  if (process.env.LINQ_API_V3_CUSTOM_HEADERS?.trim()) throw new Error('Unset LINQ_API_V3_CUSTOM_HEADERS before using Jobber.');
  return new LinqAPIV3({ apiKey, baseURL: 'https://api.linqapp.com/api/partner',
    logLevel: 'off', webhookSecret: null, fetchOptions: { redirect: 'error' } });
}

// A participant filter can include groups. The number ID is *not* the self
// handle ID. Both roles and the actual self number matter. See docs/linq.md.
export function directChat(chat, { line, phone, ownerId }) {
  if (chat?.is_group !== false || !chat.id || chat.handles?.length !== 2 ||
      chat.handles.some(h => h.left_at || h.status && h.status !== 'active')) return null;
  const self = chat.handles.find(h => h.is_me === true);
  const other = chat.handles.find(h => h.is_me === false);
  if (self?.handle !== line || !other?.handle || other.handle === line || phone && phone !== other.handle ||
      ownerId && ownerId !== (other.id || other.handle)) return null;
  return { chatId: chat.id, ownerId: other.id || other.handle, line, phone: other.handle };
}

// SDK iterator follows cursors. Automatic selection stops as soon as ambiguity
// is established. Only the private picker needs to enumerate more candidates.
export async function matchingChats(chats, expected, { all = false, retrieve } = {}) {
  const choices = new Map();
  // A list item can omit participant roles. Recheck that exact chat once.
  // Unresolved evidence cannot prove either uniqueness or absence, including
  // when a signed first text tries to bind a pending conversation.
  const uncertain = chat => chat.is_group !== false || chat.handles?.length !== 2 ||
    !chat.handles.some(h => h.is_me === true && h.handle === expected.line) ||
    !chat.handles.some(h => h.is_me === false && h.handle && h.handle !== expected.line);

  for await (let chat of chats) {
    if (chat.is_group === true) continue;
    const id = chat.id;
    if (!id) throw new Error('Linq did not identify a candidate conversation.');
    if (uncertain(chat)) {
      if (retrieve) chat = await retrieve(id);
      if (chat?.id !== id) throw new Error('Linq returned a different conversation.');
      if (chat.is_group === true) continue;
      if (uncertain(chat)) throw new Error('Linq could not verify both participants.');
    }
    const match = directChat(chat, expected);
    if (!match) continue;
    choices.set(match.chatId, match);
    if (!all && choices.size > 1) break;
  }
  return [...choices.values()];
}

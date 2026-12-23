import type { LinqAPIV3 } from '@linqapp/sdk';
import type { Chat } from '@linqapp/sdk/resources/chats/chats';
export function linqClient(apiKey: string): LinqAPIV3;
export function matchingChats(chats: AsyncIterable<Chat>, expected: {line: string; phone: string},
  options?: {retrieve: (id: string) => Promise<Chat>}): Promise<{chatId: string; ownerId: string; line: string; phone: string}[]>;

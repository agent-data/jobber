import type { NotificationAuthority } from './destination.mjs';
export function notificationFollowUpContext(input: {
  destinationRef: string; before: string; authority: NotificationAuthority; telegramMessageId?: number;
}): Promise<string[]>;

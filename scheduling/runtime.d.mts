import type { ScheduleProvider } from 'eve/schedules';
import type { RouteHandlerArgs } from 'eve/channels';
type DeliveryInput = Parameters<RouteHandlerArgs['experimental']['schedules']['deliver']>[0];
export const provider: ScheduleProvider;
/** Only call after native schedules.get authorized the exact returned schedule ID. */
export function taskPayload(scheduleId: string): Promise<unknown>;
export function validateNotificationDestination(ref: string): Promise<void>;
export function schedulerReady(): Promise<{queue: string; policy: string}>;
export function persistedDelivery(id: string): Promise<{input: DeliveryInput; finalAttempt: boolean} | null>;
export function verifyDelivery(input: DeliveryInput): Promise<boolean>;
interface NotificationOrigin {
  session_id: string; turn_id: string; call_id: string; channel?: string; schedule?: object;
}
export function persistNotification(input: {
  message: string; findings: string[];
  origin: NotificationOrigin & { channel: string };
  destinationRef?: string; blocker?: { code: string; message: string };
  prepareRouting?: () => Promise<{ destinationRef?: string; blocker?: { code: string; message: string } }>;
}): Promise<{ custody: 'persisted'; origin: NotificationOrigin }>;
export function getNotification(input: { id?: string; sessionId: string; turnId: string }): Promise<unknown>;
export function requiredRuntime(name: string): string;

export function listNotificationDestinations(): Promise<Array<{ destination_ref: string; kind: string }>>;
export function selectedLinqChat(selectionId: string): Promise<{ ownerId: string; chatId: string } | null>;
export function observeLinqDestination(input: {
  destination: import('../notifications/destination.mjs').LinqDestination;
  authority: import('../notifications/destination.mjs').NotificationAuthority;
  source: 'verified_inbound'; pendingId?: string; observedAt: string; messageId: string; protocol?: string;
}): Promise<string>;
export function latestAcceptedNotification(input: {telegramMessageId?: number; destinationRef: string; before: string; authority: import('../notifications/destination.mjs').NotificationAuthority}): Promise<unknown>;

type TerminalDestination = import('../notifications/destination.mjs').TerminalDestination;
export function terminalBindings(): Promise<{
  observeTerminal(destination: TerminalDestination, source: 'created' | 'resumed' | 'owner_message'): Promise<string>;
  endTerminal(sessionId: string): Promise<void>;
  terminal(destination: TerminalDestination, authority: import('../notifications/destination.mjs').NotificationAuthority): Promise<{ended: boolean} | null>;
}>;
export function claimTerminal(id: string, attemptId: string, ownerId: string): Promise<{sessionId: string; message: string} | null>;
export function terminalAdmission(id: string, attemptId: string, receipt: {sessionId: string; deliveryId: string}): Promise<void>;

export function telegramAccess(): Promise<{
  claim(account: object, code: string, sender: string, chat: string, topic?: string, username?: string): Promise<boolean>;
  access(account: object, sender: string, chat: string, topic?: string): Promise<{allowed: boolean; ref?: string}>;
}>;

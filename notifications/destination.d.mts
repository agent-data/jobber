export interface CodexDestination {
  kind: 'codex'; executable: string; codexHome: string; threadId: string;
  sqliteHome?: string;
}
export interface ClaudeDestination { kind: 'claude'; sessionId: string; configDirectory: string; }
export interface OpenClawDestination {
  kind: 'openclaw'; executable: string; profile: string; stateDirectory: string; configPath: string;
  gatewayUrl: string; agentId: string; channel: string; accountId: string; to: string;
  threadId?: string; sessionKey?: string;
}
export interface HermesDestination {
  kind: 'hermes'; webhookUrl: string; platform: string; chatId: string; threadId?: string; secretEnv: string;
}
interface RetiredSession {
  connectionId?: string;
  kind: 'opencode'; baseUrl: string; directory: string; sessionId: string;
  workspaceId?: string; usernameEnv?: string; passwordEnv?: string;
}
export interface AssistantAction {
  kind: 'hermes-action' | 'openclaw-action'; destinationId: string; webhookUrl: string; secretEnv: string;
}
export interface EventsDestination { kind: 'mcp-events'; destinationId: string; }
export interface LinqDestination { kind: 'linq'; ownerId: string; line: string; chatId: string; }
export const terminalOwner: 'jobber-local';
export interface TerminalDestination { kind: 'terminal'; ownerId: string; sessionId: string }
export interface TelegramDestination {
  kind: 'telegram'; connectionId: string; registration: string; botId: string; ownerId: string; chatId: string; threadId?: string;
}
export type NotificationDestination = TerminalDestination | TelegramDestination | ({ connectionId?: string } &
  (LinqDestination | EventsDestination | CodexDestination | ClaudeDestination | HermesDestination | OpenClawDestination | AssistantAction));
export function receiverPurpose(target: NotificationDestination): 'direct' | 'action' | 'subscription' | undefined;
export function notificationDestination(value: unknown): NotificationDestination | null;
export function sameRecipient(saved: NotificationDestination | null | undefined, selected: NotificationDestination | null): boolean;
export interface LinqLine {
  line: string; ownerId?: string; chatId?: string; numberId?: string; pendingId?: string; manual?: boolean;
}
export interface LinqConnection { id: string; channel: string; registration?: string; linq: LinqLine; updates?: false; }
export function linqConnections(authority: Partial<NotificationAuthority>): LinqConnection[];
export function configuredLinqChat(settings: Partial<NotificationAuthority>, selected?: LinqLine): { chatId?: string; ambiguous?: boolean };
export function telegramRuntimeKeys(registration: string): {token: string; secret: string};
export function linqRuntimeKeys(registration?: string): {key: string; secret: string};
type SavedDestination = NotificationDestination | RetiredSession;
export interface NotificationAuthority {
  terminalOwner?: string | null;
  destination: SavedDestination | null;
  destinations?: SavedDestination[];
  legacyRef?: string | null;
  connections?: { id: string; channel: string; registration?: string; linq?: LinqLine; updates?: false }[];
  linq?: {ownerId: string; line: string} | null;
}
export function savedDestinations(settings: NotificationAuthority): SavedDestination[];
export function configuredDestinations(settings: NotificationAuthority): NotificationDestination[];
export function notificationSettings(settings: unknown): Pick<NotificationAuthority, 'destination' | 'destinations' | 'legacyRef'>;
export function destinationCredentials(target: NotificationDestination): string[];
export function missingDestinationCredentials(target: NotificationDestination, env?: NodeJS.ProcessEnv, worker?: NodeJS.ProcessEnv): string[];
export function runtimeNotifications(): NotificationAuthority & {recoveryCron: string};
export function destinationReference(destination: SavedDestination): string;

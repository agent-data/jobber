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
export interface OpenCodeDestination {
  kind: 'opencode'; baseUrl: string; directory: string; sessionId: string;
  workspaceId?: string; usernameEnv?: string; passwordEnv?: string;
}
export interface EventsDestination { kind: 'mcp-events'; destinationId: string; }
export interface LinqDestination { kind: 'linq'; ownerId: string; line: string; chatId: string; }
export const terminalOwner: 'jobber-local';
export interface TerminalDestination { kind: 'terminal'; ownerId: string; sessionId: string }
export type NotificationDestination = TerminalDestination | LinqDestination | EventsDestination | OpenCodeDestination | CodexDestination | ClaudeDestination | HermesDestination | OpenClawDestination;
export function notificationDestination(value: unknown): NotificationDestination | null;
export function sameRecipient(saved: NotificationDestination | null | undefined, selected: NotificationDestination | null): boolean;
export interface NotificationAuthority { terminalOwner?: string | null; destination: NotificationDestination | null; linq?: {ownerId: string; line: string} | null; }
export function runtimeNotifications(): NotificationAuthority & {recoveryCron: string};
export function destinationReference(destination: NotificationDestination): string;

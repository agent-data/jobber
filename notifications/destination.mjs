import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { hermesDestination } from './hermes-configuration.mjs';

/** Configured identities only. Each native host owns its credentials and configuration. */
export function notificationDestination(destination) {
  if (destination === null) return null;
  const path = 'notifications.destination';
  if (destination?.kind === 'linq') {
    const fields = ['kind', 'ownerId', 'line', 'chatId'];
    for (const field of Object.keys(destination)) if (!fields.includes(field))
      throw new Error(`${path}.${field} is not a supported Linq identity field.`);
    for (const field of fields) if (typeof destination[field] !== 'string' || !destination[field].trim())
      throw new Error(`${path}.${field} must identify the established Linq conversation.`);
    return Object.fromEntries(fields.map(field => [field, destination[field]]));
  }
  if (destination?.kind === 'openclaw') {
    const required = ['kind', 'executable', 'profile', 'stateDirectory', 'configPath', 'gatewayUrl', 'agentId', 'channel', 'accountId', 'to'];
    const fields = [...required, 'threadId', 'sessionKey'];
    for (const field of Object.keys(destination)) if (!fields.includes(field))
      throw new Error(`${path}.${field} is not a supported OpenClaw destination setting. Supported fields: ${fields.join(', ')}.`);
    for (const field of fields) if (required.includes(field) || destination[field] !== undefined) {
      if (typeof destination[field] !== 'string' || !destination[field].trim())
        throw new Error(`${path}: ${field} must be a nonempty string for the selected OpenClaw destination.`);
    }
    // Native send excludes internal webchat. Credentials remain with native auth, not CLI argv.
    if (destination.channel.toLowerCase() === 'webchat')
      throw new Error(`${path}.channel: select a native messaging channel. OpenClaw send does not target internal webchat.`);
    const url = new URL(destination.gatewayUrl);
    if (url.username || url.password)
      throw new Error(`${path}.gatewayUrl: use OpenClaw native authentication instead of URL credentials.`);
    return Object.fromEntries(fields.filter(field => destination[field] !== undefined).map(field => [field, destination[field]]));
  }
  if (destination?.kind === 'hermes') return hermesDestination(destination);
  if (destination?.kind === 'mcp-events') {
    for (const field of Object.keys(destination)) if (!['kind','destinationId'].includes(field))
      throw new Error(`${path}.${field} is not a supported MCP Events destination setting.`);
    if (typeof destination.destinationId !== 'string' || !destination.destinationId.trim())
      throw new Error('notifications.destination.destinationId is required for MCP Events.');
    return { kind: 'mcp-events', destinationId: destination.destinationId };
  }
  if (destination?.kind === 'opencode') {
    const required = ['baseUrl', 'directory', 'sessionId'];
    const optional = ['workspaceId', 'usernameEnv', 'passwordEnv'];
    const fields = ['kind', ...required, ...optional];
    for (const field of Object.keys(destination)) if (!fields.includes(field))
      throw new Error(`${path}.${field} is not a supported OpenCode destination setting.`);
    for (const field of [...required, ...optional.filter(key => destination[key] !== undefined)])
      if (typeof destination[field] !== 'string' || !destination[field].trim())
        throw new Error(`${path}: ${field} must be a nonempty string for the selected OpenCode destination.`);
    const url = new URL(destination.baseUrl);
    if (url.username || url.password)
      throw new Error('Store OpenCode credentials in the named private environment variables, not in its retained destination URL.');
    return Object.fromEntries(fields.filter(field => destination[field] !== undefined).map(field => [field, destination[field]]));
  }
  if (destination?.kind === 'claude') {
    const fields = ['kind', 'sessionId', 'configDirectory'];
    for (const field of Object.keys(destination)) if (!fields.includes(field))
      throw new Error(`${path}.${field} is not a supported Claude destination setting. Supported fields: ${fields.join(', ')}.`);
    for (const field of ['sessionId', 'configDirectory']) {
      if (typeof destination[field] !== 'string' || !destination[field].trim())
        throw new Error(`${path}: ${field} is required for the selected Claude destination.`);
    }
    return { kind: 'claude', sessionId: destination.sessionId, configDirectory: destination.configDirectory };
  }
  if (destination?.kind !== 'codex') throw new Error(`${path}: select the codex, claude, hermes, openclaw, opencode or mcp-events adapter.`);
  const fields = ['kind', 'executable', 'codexHome', 'sqliteHome', 'threadId'];
  for (const field of Object.keys(destination)) if (!fields.includes(field))
    throw new Error(`${path}.${field} is not a supported Jobber setting. Supported fields: ${fields.join(', ')}.`);
  for (const field of ['executable', 'codexHome', 'threadId']) {
    if (typeof destination[field] !== 'string' || !destination[field].trim())
      throw new Error(`${path}: ${field} is required for the selected Codex destination.`);
  }
  for (const field of ['sqliteHome']) {
    if (destination[field] !== undefined && (typeof destination[field] !== 'string' || !destination[field].trim()))
      throw new Error(`${path}: ${field} must be a nonempty string when supplied.`);
  }
  // Retain only connection identities. The host continues to own credentials/configuration.
  return Object.fromEntries(fields
    .filter(field => destination[field] !== undefined).map(field => [field, destination[field]]));
}

/** Recipient identity excludes repairable transport settings. See DESTINATIONS.md. */
function recipientIdentity(value) {
  switch (value?.kind) {
    case 'terminal': return [value.kind, value.ownerId, value.sessionId];
    case 'linq': return [value.kind, value.ownerId, value.line, value.chatId];
    case 'openclaw': return [value.kind, value.profile, value.stateDirectory, value.configPath, value.gatewayUrl, value.agentId, value.channel, value.accountId, value.to, value.threadId ?? null, value.sessionKey ?? null];
    case 'hermes': return [value.kind, value.webhookUrl, value.platform, value.chatId, value.threadId ?? null];
    case 'mcp-events': return [value.kind, value.destinationId];
    case 'opencode': return [value.kind, new URL(value.baseUrl).href, value.directory, value.workspaceId ?? null, value.sessionId];
    case 'claude': return [value.kind, value.configDirectory, value.sessionId];
    case 'codex': return [value.kind, value.codexHome, value.sqliteHome ?? null, value.threadId];
    default: return null;
  }
}
export function sameRecipient(saved, selected) {
  const a = recipientIdentity(saved), b = recipientIdentity(selected);
  return a !== null && b !== null && isDeepStrictEqual(a, b);
}
export function destinationReference(destination) {
  // Terminal identities come exclusively from authenticated enrollment, never config.
  const identity = recipientIdentity(destination?.kind === 'terminal' ? destination : notificationDestination(destination));
  if (!identity) throw new Error('An unresolved destination has no recipient reference.');
  return 'destination:' + createHash('sha256').update(JSON.stringify(identity)).digest('hex');
}
export function runtimeNotifications() {
  const value = process.env.JOBBER_NOTIFICATIONS_CONFIG;
  if (!value) throw new Error('JOBBER_NOTIFICATIONS_CONFIG is missing. Start Jobber through its normal runtime.');
  const settings = JSON.parse(value);
  return { terminalOwner: process.env.JOBBER_CONNECTION_PASSWORD ? terminalOwner : null, destination: notificationDestination(settings.destination), recoveryCron: settings.recoveryCron, linq: settings.linq ?? null };
}

export const terminalOwner = 'jobber-local';

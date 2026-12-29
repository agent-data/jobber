import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { hermesDestination, hermesEndpoint } from './hermes-configuration.mjs';

// Ordinary host webhooks have different contracts from a direct chat send
// and from MCP Events. See HERMES.md and OPENCLAW.md for the native routes.
export function receiverPurpose(target) {
  if (target.kind === 'hermes-action' || target.kind === 'openclaw-action') return 'action';
  if (target.kind === 'hermes' || target.kind === 'openclaw') return 'direct';
  if (target.kind === 'mcp-events') return 'subscription';
}

function assistantAction(value) {
  const fields = ['kind', 'destinationId', 'webhookUrl', 'secretEnv'];
  for (const field of Object.keys(value)) if (!fields.includes(field))
    throw new Error('An assistant action uses ' + fields.join(', ') + '. Configure result routing on the host.');
  for (const field of fields) if (typeof value[field] !== 'string' || !value[field].trim())
    throw new Error('An assistant action needs ' + field + '. Use a non-private destinationId for discovery.');
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(value.secretEnv))
    throw new Error('Use the name of a private environment variable for secretEnv.');
  const url = URL.parse(value.webhookUrl);
  if (!url || !['http:', 'https:'].includes(url.protocol) || !isLoopback(url) ||
      url.username || url.password || url.search || url.hash)
    throw new Error('Use an HTTP or HTTPS loopback webhook URL without credentials, query or fragment.');
  if (value.kind === 'hermes-action') hermesEndpoint(value);
  else if (!url.pathname.split('/').filter(Boolean).length || /\/(?:agent|wake)\/?$/.test(url.pathname))
    throw new Error('Select a named OpenClaw hook mapping for one assistant action.');
  return { ...value, webhookUrl: url.href };
}

export function isLoopback(url) {
  return url.hostname === '[::1]' || /^127(?:\.\d+){3}$/.test(url.hostname);
}

/** Configured identities only. Each native host owns its credentials and configuration. */
export function notificationDestination(destination) {
  if (destination?.kind === 'opencode')
    throw new Error('Direct OpenCode delivery was removed. Use MCP Events for new updates.');
  return savedDestination(destination);
}

// Keep the old session identity readable for saved settings and outbox references.
// Only configuredDestinations supplies active receivers. See EVENTS.md.
function savedDestination(destination) {
  if (destination === null) return null;
  if (destination?.connectionId !== undefined) {
    const { connectionId, ...identity } = destination;
    if (typeof connectionId !== 'string' || !/^[a-z][a-z0-9_-]*(?::[a-z0-9][a-z0-9_-]*)?$/.test(connectionId))
      throw new Error('Use a stable, non-private connection ID for the selected destination.');
    return { ...savedDestination(identity), connectionId };
  }
  const path = 'notifications.destination';
  if (destination?.kind === 'telegram') throw new Error('Pair the Telegram chat privately through setup. A host setting cannot grant Telegram access.');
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
  if (destination && receiverPurpose(destination) === 'action') return assistantAction(destination);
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
      throw new Error('Remove credentials from the saved OpenCode URL.');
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
  if (destination?.kind !== 'codex') throw new Error(`${path}: select the codex, claude, hermes, hermes-action, openclaw, openclaw-action or mcp-events adapter.`);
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
  if (value?.connectionId !== undefined) {
    const { connectionId, ...unscoped } = value;
    const identity = recipientIdentity(unscoped);
    return identity && [connectionId, identity];
  }
  switch (value?.kind) {
    case 'telegram': return [value.kind, value.registration, value.botId, value.ownerId, value.chatId, value.threadId ?? null];
    case 'terminal': return [value.kind, value.ownerId, value.sessionId];
    case 'linq': return [value.kind, value.ownerId, value.line, value.chatId];
    case 'openclaw': return [value.kind, value.profile, value.stateDirectory, value.configPath, value.gatewayUrl, value.agentId, value.channel, value.accountId, value.to, value.threadId ?? null, value.sessionKey ?? null];
    case 'hermes-action':
    case 'openclaw-action': return [value.kind, value.destinationId, new URL(value.webhookUrl).href];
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
  // Terminal and Telegram identities come exclusively from authenticated enrollment, never config.
  const identity = recipientIdentity(['terminal', 'telegram'].includes(destination?.kind) ? destination : savedDestination(destination));
  if (!identity) throw new Error('An unresolved destination has no recipient reference.');
  return 'destination:' + createHash('sha256').update(JSON.stringify(identity)).digest('hex');
}
// An existing explicit selection keeps its exact identity. Adding a receiver
// never changes the meaning of an omitted reference. See DESTINATIONS.md.
export function notificationSettings(settings = {}) {
  if (settings.destinations !== undefined && !Array.isArray(settings.destinations))
    throw new Error('notifications.destinations must be an array of recipient settings.');
  const destination = savedDestination(settings.destination ?? null);
  const destinations = (settings.destinations ?? []).map(savedDestination);
  const legacyRef = settings.legacyRef ?? (destination ? destinationReference(destination) : null);
  if (legacyRef !== null && (typeof legacyRef !== 'string' || !/^destination:[a-f0-9]{64}$/.test(legacyRef)))
    throw new Error('Check notifications.legacyRef. It must preserve the original task destination reference.');
  const seen = new Set();
  const hermesRoutes = new Map();
  for (const item of savedDestinations({ destination, destinations })) {
    // Hermes selects deliver_only on the route before returning any receipt.
    // A mismatched receipt would be too late to prevent a model run.
    if (item.kind === 'hermes' || item.kind === 'hermes-action') {
      const { url, prefix, profile, route } = hermesEndpoint(item);
      const key = JSON.stringify([url.origin, prefix, profile, route]);
      const prior = hermesRoutes.get(key);
      if (prior && prior.kind !== item.kind)
        throw new Error('Use separate Hermes routes for direct delivery and assistant actions.');
      if (prior && item.kind === 'hermes' && (prior.platform !== item.platform ||
          prior.chatId !== item.chatId || prior.threadId !== item.threadId))
        throw new Error('Use separate Hermes routes for different platforms, chats or topics.');
      hermesRoutes.set(key, item);
    }
    const ref = destinationReference(item);
    if (seen.has(ref)) throw new Error('Keep one configuration per recipient. Repair the existing destination instead of duplicating it.');
    seen.add(ref);
  }
  return { destination, destinations, legacyRef };
}

export function configuredDestinations(settings) {
  // A launch can adopt a legacy queue only for a line still enabled for
  // updates. Plain receiver settings have no connection list.
  const lines = settings?.connections && new Set(linqUpdateConnections(settings).map(entry => entry.linq.line));
  return savedDestinations(settings).filter(item => item.kind !== 'opencode' &&
    (item.kind !== 'linq' || !lines || lines.has(item.line)));
}

export function savedDestinations(settings) {
  const entries = settings?.destinations ?? [];
  return settings?.destination ? [settings.destination, ...entries] : entries;
}

export function destinationCredentials(target) {
  const names = target.kind === 'hermes' || receiverPurpose(target) === 'action' ? [target.secretEnv]
    : target.kind === 'linq' ? ['LINQ_API_KEY'] : [];
  return names.filter(Boolean);
}

export function missingDestinationCredentials(target, env = process.env, worker) {
  return destinationCredentials(target).filter(name => !env[name]?.trim() || (worker && !worker[name]?.trim()));
}

export function runtimeNotifications() {
  const value = process.env.JOBBER_NOTIFICATIONS_CONFIG;
  if (!value) throw new Error('JOBBER_NOTIFICATIONS_CONFIG is missing. Start Jobber through its normal runtime.');
  const settings = JSON.parse(value);
  // Older installations withdrew terminal updates by removing this entry.
  // Keep that choice independent of authenticated access to local chat.
  const terminal = !settings.connections || settings.connections.some(item => item.channel === 'terminal');
  return { ...notificationSettings(settings), connections: settings.connections,
    terminalOwner: terminal && process.env.JOBBER_CONNECTION_PASSWORD ? terminalOwner : null,
    recoveryCron: settings.recoveryCron, linq: settings.linq ?? null };
}

export const terminalOwner = 'jobber-local';

// Labels scope configuration, never the immutable Linq recipient. The provider
// tuple (sender ID, receiving line, chat UUID) already identifies that chat.
export function configuredLinqChat(settings, selected) {
  if (selected?.chatId) return { chatId: selected.chatId };
  if (!selected?.ownerId) return {};
  const matches = savedDestinations(settings).filter(target => target.kind === 'linq' &&
    target.line === selected.line && target.ownerId === selected.ownerId);
  if (matches.length > 1) return { ambiguous: true };
  return matches.length ? { chatId: matches[0].chatId } : {};
}

export function linqConnections(authority) {
  const lines = (authority.connections ?? []).filter(entry => entry.channel === 'linq' && entry.linq);
  const legacy = authority.connections?.find(item => item.id === 'linq');
  if (authority.linq && !legacy?.linq && (!authority.connections || legacy))
    lines.push({ ...legacy, id: 'linq', channel: 'linq', linq: authority.linq });
  return lines;
}

// Eve still authenticates and replies on withdrawn lines. Only the
// proactive paths use this subset. See DESTINATIONS.md.
export function linqUpdateConnections(authority) {
  return linqConnections(authority).filter(entry => entry.updates !== false);
}

export function telegramRuntimeKeys(registration) {
  const prefix = 'JOBBER_ACTIVE_TELEGRAM_' + registration + '_';
  return { token: prefix + 'TOKEN', secret: prefix + 'SECRET' };
}

export function linqRuntimeKeys(registration) {
  const suffix = registration ? '_JOBBER_' + registration : '';
  return { key: 'LINQ_API_KEY' + suffix, secret: 'LINQ_WEBHOOK_SECRET' + suffix };
}

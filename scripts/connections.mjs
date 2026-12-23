import { selectTelegramModes, telegramReview } from './telegram-account.mjs';
import { configuredDestinations, destinationCredentials, destinationReference, missingDestinationCredentials, notificationSettings } from '../notifications/destination.mjs';

// Eve discovers routes independently of account setup. Keep review offline.
// https://eve.dev/docs/channels#where-channels-live and https://eve.dev/docs/install-integrations
const choices = [
  { channel: 'terminal', label: 'Terminal', prerequisite: 'Use a shell on this computer. Start or resume a session to receive updates.' },
  { channel: 'linq', label: 'iMessage or SMS via Linq', prerequisite: 'Use an existing Linq account, API key and assigned line.' },
  { channel: 'telegram', label: 'Telegram', prerequisite: 'Get a bot token from BotFather and pair your private chat.' },
  { channel: 'mcp', label: 'Trusted assistant via MCP', prerequisite: 'Connect a local MCP client with the shared owner password.' },
  { channel: 'a2a', label: 'Trusted assistant via A2A', prerequisite: 'Connect a local A2A client with the shared owner password.' },
];

export const accessNotices = [
  // https://eve.dev/docs/sandbox/host
  'Only connect trusted senders. Anyone who can ask Jobber to work can run commands and use files available to your account outside the workspace.',
  'An assistant helping install Jobber gets no ongoing access from setup. Sharing the owner password grants inspection and control. Removing a client leaves copied passwords valid.',
  'Assistant updates need a separate receiver. MCP Events needs a compatible subscriber. Claude, Codex, OpenCode, OpenClaw and Hermes need their own delivery setup. Assistant processing can use a model and tools.',
];

function selection(value) {
  const id = value === 'imessage' ? 'linq' : value;
  if (typeof id !== 'string' || !/^(terminal|(?:linq|telegram|mcp|a2a)(?::[a-z0-9][a-z0-9_-]*)?)$/.test(id))
    throw new Error('Choose terminal, linq, telegram, mcp or a2a. Name additional connections like mcp:work.');
  return { id, channel: id.split(':')[0] };
}

export function selectedConnections(saved, edits = {}) {
  const selected = new Map();
  const botIds = new Set();
  if (saved.connections !== undefined && !Array.isArray(saved.connections))
    throw new Error('connections must be a list of selected connections.');
  for (const item of saved.connections ?? []) {
    const entry = selection(item?.id);
    const fields = ['id', 'channel'];
    if (item.channel === 'telegram' && item.telegram) {
      fields.push('telegram');
      if (item.registration !== undefined) fields.push('registration');
      const verified = item.registration !== undefined || item.telegram.botId !== undefined || item.telegram.username !== undefined;
      if (!['poll', 'webhook'].includes(item.telegram.mode) ||
          Object.keys(item.telegram).some(key => !['mode', 'botId', 'username'].includes(key)) ||
          verified && (typeof item.registration !== 'string' || !/^[a-f0-9]{32}$/.test(item.registration) ||
            typeof item.telegram.botId !== 'string' || typeof item.telegram.username !== 'string' ||
            !/^[1-9][0-9]*$/.test(item.telegram.botId) || !/^[A-Za-z0-9_]+$/.test(item.telegram.username ?? '') ||
            botIds.has(item.telegram.botId)))
        throw new Error('Check the saved Telegram connection and receiving mode. Each bot can have only one receiver.');
      if (verified) botIds.add(item.telegram.botId);
    }
    if (entry.channel !== item.channel || entry.id !== item.id || Object.keys(item).some(key => !fields.includes(key)))
      throw new Error('Each connection needs a matching id and channel. Check your saved connections.');
    if (selected.has(entry.id)) throw new Error('Use a distinct ID for each connection.');
    selected.set(entry.id, { ...item });
  }
  // The original preview enrolled authenticated terminal sessions even with a phone.
  if (!saved.connections && saved.models?.main) selected.set('terminal', selection('terminal'));
  if (saved.setupChannel) {
    const entry = selection(saved.setupChannel);
    selected.set(entry.id, entry);
  }
  if (saved.linq) selected.set('linq', selection('linq'));
  const removals = new Set((edits.remove ?? []).map(value => selection(value).id));
  for (const id of removals) {
    if (!selected.delete(id)) throw new Error('Choose a saved connection ID to remove. Review setup again.');
  }
  for (const id of edits.repair ?? []) {
    if (!selected.has(selection(id).id)) throw new Error('Choose a retained connection ID to repair. Review setup again.');
  }
  for (const value of edits.channel ?? []) {
    const entry = selection(value);
    if (removals.has(entry.id)) throw new Error('Do not add and remove the same connection in one command.');
    if (!selected.has(entry.id)) selected.set(entry.id, entry);
  }
  return [...selected.values()];
}

export function connectionChanges(saved, edits) {
  const connections = selectedConnections(saved, edits);
  selectTelegramModes(connections, edits);
  const candidate = { ...saved, connections };
  delete candidate.setupChannel;
  if (!connections.some(entry => entry.id === 'linq')) candidate.linq = null;
  const notifications = notificationSettings(saved.notifications);
  const removals = new Set(edits['remove-destination'] ?? []);
  for (const target of configuredDestinations(notifications)) {
    const ref = destinationReference(target);
    if (!removals.delete(ref) && !(target.kind === 'linq' && saved.linq && !candidate.linq)) continue;
    if (target === notifications.destination) notifications.destination = null;
    else notifications.destinations = notifications.destinations.filter(entry => entry !== target);
  }
  if (removals.size) throw new Error('Choose a saved destination reference to remove. Review setup again.');
  candidate.notifications = { ...saved.notifications, ...notifications };
  return candidate;
}

export function connectionReview(settings, runtime) {
  const connections = settings.connections.map(connection => {
    const { id, channel } = connection;
    if (channel === 'telegram') return telegramReview(connection, runtime);
    const choice = choices.find(item => item.channel === channel);
    if (id === 'linq') {
      const connected = runtime?.state === 'ready' && runtime.listener?.ready;
      const manual = settings.linq && process.env.LINQ_WEBHOOK_SECRET?.trim();
      return { id, channel, conversation: connected ? 'listener connected' : runtime?.listenerIssue ? 'unavailable'
          : manual ? 'manual webhook, unverified' : settings.linq ? 'configured, unverified' : 'setup needed',
        delivery: runtime?.listener?.destinationRef ? 'bound, unverified' : 'not established',
        next: runtime?.listenerIssue ?? (connected ? 'Send a direct message to check for a reply.'
          : manual ? 'Check your manual webhook and message delivery.' : runtime?.listener ? 'Check the private listener log and stop Jobber before restarting.'
          : settings.linq ? 'Start Jobber and check the listener in status.' : choice.prerequisite) };
    }
    const terminal = channel === 'terminal';
    return { id, channel, conversation: terminal ? (runtime?.state === 'ready' ? 'available' : 'selected') : 'setup needed',
      delivery: terminal ? 'requires an active session' : 'not established',
      next: terminal ? 'Run npm run connect after startup.' : choice.prerequisite };
  });
  const notifications = notificationSettings(settings.notifications);
  const destinations = configuredDestinations(notifications).map(target => {
    const missing = missingDestinationCredentials(target);
    return { kind: target.kind, connectionId: target.connectionId, destination_ref: destinationReference(target),
      credentials: destinationCredentials(target), legacy: notifications.destination === target, delivery: missing.length ? 'missing credentials' : 'configured, unverified',
      next: missing.length ? 'Set ' + missing.join(', ') + ' privately and restart Jobber.'
        : 'Check the selected receiver and confirm arrival separately.' };
  });
  const byConnection = Map.groupBy(destinations, item => item.connectionId);
  for (const entry of connections) {
    const targets = byConnection.get(entry.id);
    if (targets) entry.delivery = targets.map(item => item.delivery).join(', ');
  }
  return { choices, connections, destinations, notices: accessNotices };
}

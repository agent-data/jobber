import { isDeepStrictEqual } from 'node:util';
import { validateAssistant } from './assistant-clients.mjs';
import { command } from './setup-commands.mjs';
import { selectTelegramModes, telegramReview } from './telegram-account.mjs';
import { configuredDestinations, savedDestinations, linqConnections, linqRuntimeKeys, receiverPurpose, destinationCredentials, destinationReference, missingDestinationCredentials, notificationSettings } from '../notifications/destination.mjs';

import { linqInputs, validateLinqConnection } from './linq-settings.mjs';

// Eve discovers routes independently of account setup. Keep review offline.
// https://eve.dev/docs/channels#where-channels-live and https://eve.dev/docs/install-integrations
export const choices = [
  { channel: 'terminal', label: 'Terminal', prerequisite: 'Use a shell on this computer. Start or resume a session to receive updates.' },
  { channel: 'linq', label: 'iMessage, RCS or SMS via Linq', prerequisite: 'Use an existing Linq account, API key and assigned line.' },
  { channel: 'telegram', label: 'Telegram', prerequisite: 'Get a bot token from BotFather and pair your private chat.' },
  { channel: 'mcp', label: 'AI assistant via MCP (OpenClaw, Hermes, …)', prerequisite: 'Use a local Streamable HTTP client with Basic authentication.' },
  { channel: 'a2a', label: 'AI assistant via A2A (Agent2Agent)', prerequisite: 'Use a local A2A 1.0 client with JSON-RPC and Basic authentication.' },
];

// https://eve.dev/docs/sandbox/host
export const callerAccess = 'Only connect trusted senders. Anyone who can ask Jobber to work can run commands and use files available to your account outside the workspace.';
export const assistantNotices = [
  'An assistant helping install Jobber gets no ongoing access from setup. A shared owner password grants inspection, owner controls and access to known conversations, including approvals. Remove a registration in its host. Copied passwords remain valid.',
  'Assistant updates need a separate receiver. MCP Events needs a compatible subscriber. Claude, Codex, OpenClaw and Hermes need their own delivery setup. Assistant processing can use a model and tools.',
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
    if (item.assistant !== undefined) {
      validateAssistant(entry.channel, item.assistant);
      fields.push('assistant');
    }
    if (['linq', 'telegram'].includes(entry.channel) && item.deferred === true) fields.push('deferred');
    if (entry.channel === 'linq' && item.updates === false) fields.push('updates');
    if (entry.channel === 'linq' && item.linq) {
      validateLinqConnection(item, [...selected.values()], saved.linq);
      fields.push('linq', 'registration');
    }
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
    if (!selected.has(entry.id)) selected.set(entry.id, entry);
  }
  if (saved.linq && !selected.has('linq')) selected.set('linq', selection('linq'));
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

// A stopped installation cannot enumerate database-only pairings. Name the
// affected scope and every known reference without changing delivery history.
export function connectionImpact(saved, proposed) {
  const impact = [];
  for (const item of selectedConnections(saved)) {
    const next = proposed.connections.find(entry => entry.id === item.id);
    if (next && next.updates !== item.updates) {
      impact.push(item.id + (next.updates === false
        ? ' · Turn off updates for all chats on this line, including a pending selection. Keep the connection for replies.'
        : ' · Restore updates for the selected chat. Pending deliveries can resume. An uncertain send may need reconciliation. Updates saved without a destination stay unsent.'));
    }
    if (next && next.registration === item.registration) continue;
    const { id } = item;
    if (item.channel === 'telegram' && item.telegram?.botId)
      impact.push(id + ' · @' + item.telegram.username + ' · all paired chats and topics lose updates. Pairing details unavailable while stopped.');
    if (item.channel === 'mcp' || item.channel === 'a2a')
      impact.push(id + ' · Remove setup guidance only. Copied passwords, client registrations and separate update receivers remain active.');
    if (item.channel === 'terminal') impact.push('Updates will stop for all terminal chats. Local chat remains available.');
    const line = item.linq ?? (id === 'linq' && saved.linq);
    if (!line) continue;
    const refs = new Set(savedDestinations(saved.notifications).filter(target =>
      target.kind === 'linq' && target.line === line.line).map(destinationReference));
    if (line.chatId) refs.add(destinationReference({ kind: 'linq', line: line.line, ownerId: line.ownerId, chatId: line.chatId }));
    impact.push(id + ' · all chats on ' + line.line + ' lose updates. Additional bindings unavailable while stopped.', ...refs);
  }
  return impact;
}

export function connectionChanges(saved, edits) {
  // A provider lookup happens outside the save. Refuse to apply its result
  // to a changed account, pending binding or destination (including legacy).
  const before = edits.connectionSource;
  if (before && (!isDeepStrictEqual(selectedConnections(before), selectedConnections(saved)) ||
      !isDeepStrictEqual(before.linq ?? null, saved.linq ?? null) ||
      !isDeepStrictEqual(notificationSettings(before.notifications), notificationSettings(saved.notifications))))
    throw new Error('Connections changed during setup. Reopen setup to review the current accounts.');
  const connections = selectedConnections(saved, edits);
  selectTelegramModes(connections, edits);
  for (const item of connections) {
    const assistant = edits.assistants?.get(item.id);
    if (assistant) {
      validateAssistant(item.channel, assistant);
      item.assistant = assistant;
    }
    const checked = edits.checked?.get(item.id);
    if (checked) {
      Object.assign(item, checked);
      if (checked.linq || checked.registration) delete item.deferred;
    } else if (edits.deferredPhones?.has(item.id)) item.deferred = true;
  }
  const candidate = { ...saved, connections };
  delete candidate.setupChannel;
  if (!connections.some(entry => entry.id === 'linq') || edits.checked?.has('linq')) candidate.linq = null;
  const removedLines = new Set(selectedConnections(saved).filter(item => item.channel === 'linq' &&
    !connections.some(entry => entry.id === item.id)).map(item => item.linq?.line ?? (item.id === 'linq' && saved.linq?.line)));
  const notifications = notificationSettings(saved.notifications);
  const removals = new Set(edits['remove-destination'] ?? []);
  const withdraw = new Set(edits['withdraw-updates'] ?? []);
  const restore = new Set(edits['restore-updates'] ?? []);
  for (const entry of connections) {
    if (entry.channel !== 'linq') continue;
    const { id, linq } = entry;
    // A reference may only disable the exact selected tuple. Historical
    // references can narrow a legacy selection, so keep them on withdrawal.
    if (removals.size && linq?.chatId) {
      const target = { kind: 'linq', line: linq.line, ownerId: linq.ownerId, chatId: linq.chatId };
      if (removals.delete(destinationReference(target))) withdraw.add(id);
      if (removals.delete(destinationReference({ ...target, connectionId: id }))) withdraw.add(id);
    }
    if (withdraw.has(id) && restore.has(id))
      throw new Error('Choose either withdrawal or restoration for each Linq connection.');
    if (withdraw.delete(id)) entry.updates = false;
    if (restore.delete(id)) delete entry.updates;
  }
  if (withdraw.size || restore.size)
    throw new Error('Choose the exact Linq connection ID shown in setup. Review the selected lines again.');
  for (const target of savedDestinations(notifications)) {
    const ref = destinationReference(target);
    if (target.kind === 'linq' ? !removedLines.has(target.line) : !removals.delete(ref)) continue;
    if (target === notifications.destination) notifications.destination = null;
    else notifications.destinations = notifications.destinations.filter(entry => entry !== target);
  }
  if (removals.size) throw new Error('Choose a current destination reference. For a pending, changed or ambiguous Linq chat, review the line and use --withdraw-updates with its connection ID.');
  candidate.notifications = { ...saved.notifications, ...notifications };
  return candidate;
}

// Several clients share one native endpoint. Only offer registration at the
// current launcher origin. A saved selection proves no host access. See docs/mcp.md.
export function callerUrl(channel, runtime) {
  if (runtime?.state !== 'ready') return;
  const address = URL.parse(runtime.eve?.url);
  if (address?.protocol !== 'http:' || address.hostname !== '127.0.0.1' ||
      address.username || address.password || address.port === '0') return;
  return address.origin + (channel === 'mcp' ? '/eve/v1/mcp' : '/.well-known/agent-card.json');
}

// Status can run in a different shell long after launch. Keep only names,
// scoped by recipient, from both actual child environments. See docs/channels.md.
export function receiverCredentials(authority, eve, worker) {
  const lines = linqConnections(authority);
  const evidence = {};
  for (const target of configuredDestinations(authority)) {
    const credentials = destinationCredentials(target);
    if (!credentials.length) continue;
    const ref = destinationReference(target);
    if (target.kind === 'linq') {
      const line = lines.find(entry => entry.linq.line === target.line);
      if (!line) continue;
      const { key } = linqRuntimeKeys(line.registration);
      const names = [linqInputs(line.id).key];
      evidence[ref] = { credentials: names, missing: eve[key]?.trim() && worker[key]?.trim() ? [] : names };
    } else {
      const missing = missingDestinationCredentials(target, eve, worker);
      evidence[ref] = { credentials, missing };
    }
  }
  return evidence;
}

export function connectionReview(settings, runtime, retained) {
  const connections = settings.connections.map(connection => {
    const { id, channel, linq } = connection;
    if (channel === 'telegram') return { ...telegramReview(connection, runtime, retained?.has(id)), deferred: connection.deferred };
    const choice = choices.find(item => item.channel === channel);
    if (channel === 'linq') {
      const config = linq ?? (id === 'linq' && settings.linq);
      const names = linqInputs(id);
      const status = runtime?.linqStatus?.[id];
      const listener = status?.listener ?? (id === 'linq' && runtime?.listener);
      const manual = status?.manual ?? (config && (config.manual ?? Boolean(process.env[names.secret]?.trim())));
      const issue = status?.issue ?? (id === 'linq' && runtime?.listenerIssue);
      const connected = runtime?.state === 'ready' && listener?.ready && !issue;
      const bound = status?.destinationRef || listener?.destinationRef;
      const pending = config?.pendingId && !bound;
      const conversation = connected ? 'listener connected' : issue || listener && !listener.ready ? 'unavailable'
        : manual ? 'manual webhook, unverified' : config ? 'configured, unverified' : 'setup needed';
      if (connection.updates === false)
        return { id, channel, deferred: connection.deferred, conversation, delivery: 'off', updates: false,
          next: issue || 'Updates are off. Keep this connection for replies or restore updates in setup.',
          listenerMode: config ? (manual ? 'manual' : 'local') : undefined };
      const delivery = bound ? 'bound, unverified' : status?.deliveryIssue ? 'unavailable'
        : pending ? 'waiting for a direct text' : config?.chatId ? 'selected, unverified' : 'not established';
      const next = issue || status?.deliveryIssue || (pending ? 'Check live status first. Only text from your selected phone once the listener is connected or you have verified manual forwarding.'
        : connected ? 'Send a message to check for a reply.' : manual ? 'Check the manual webhook and message delivery.'
        : listener ? 'Check the private Linq log. Stop Jobber before restarting.'
        : config ? 'Start Jobber and check the listener in status.' : choice.prerequisite);
      return { id, channel, deferred: connection.deferred, conversation, delivery, next, listenerMode: config ? (manual ? 'manual' : 'local') : undefined };
    }
    if (channel === 'mcp' || channel === 'a2a') {
      const url = callerUrl(channel, runtime);
      const step = channel === 'mcp' ? 'Check the server URL and discover the five Jobber tools.'
        : 'Read the Agent Card and verify the local JSON-RPC address before connecting.';
      return { id, channel, app: connection.assistant?.app, deferred: connection.assistant?.deferred, url, conversation: url ? 'Jobber ready, host unverified' : 'selected',
        delivery: 'not established',
        next: url ? step + ' See docs/mcp.md for private registration and repair.'
          : choice.prerequisite + ` After startup, run ${command('status')} for the current address.` };
    }
    const terminal = channel === 'terminal';
    return { id, channel, conversation: terminal ? (runtime?.state === 'ready' ? 'available' : 'selected') : 'setup needed',
      delivery: terminal ? 'requires an active session' : 'not established',
      next: terminal ? `Run ${command('connect')} after startup.` : choice.prerequisite };
  });
  const notifications = notificationSettings(settings.notifications);
  const withdrawn = new Map(linqConnections(settings).filter(item => item.updates === false).map(item => [item.linq.line, item.id]));
  const destinations = savedDestinations(notifications).map(target => {
    const ref = destinationReference(target);
    if (target.kind === 'opencode')
      return { kind: target.kind, connectionId: target.connectionId, destination_ref: ref, legacy: notifications.destination === target,
        credentials: [], delivery: 'unavailable',
        next: `Direct OpenCode delivery was removed. Use MCP Events for new updates. Review removal with ${command('setup', '--json --remove-destination', true)} ` + ref };
    if (target.kind === 'linq' && withdrawn.has(target.line))
      return { kind: target.kind, connectionId: withdrawn.get(target.line), destination_ref: ref,
        legacy: notifications.destination === target, credentials: [], delivery: 'off',
        next: 'Saved for the original chat. Restore updates for this line in setup.' };
    const active = runtime?.receiverCredentials?.[ref];
    const credentials = active?.credentials ?? destinationCredentials(target);
    const missing = runtime && credentials.length ? active?.missing : missingDestinationCredentials(target);
    const purpose = receiverPurpose(target);
    const next = purpose === 'action' ? 'The assistant can run a model and tools. Check its instructions and result destination.'
      : purpose === 'direct' ? 'Check the messaging chat and topic for finished text without a model run.'
      : purpose === 'subscription' ? 'Use setup:events for this reference. Check the subscribing conversation and its model and tool use.'
      : 'Check the selected receiver and confirm arrival separately.';
    return { kind: target.kind, purpose, connectionId: target.connectionId, destination_ref: ref,
      credentials, legacy: notifications.destination === target,
      delivery: !missing ? 'unknown' : missing.length ? 'missing credentials' : 'configured, unverified',
      next: !missing ? 'Credential status at launch is unavailable. Check setup and restart Jobber. ' + next
        : missing.length ? 'Set ' + missing.join(', ') + ' privately and restart Jobber. ' + next : next };
  });
  const byConnection = Map.groupBy(destinations, item => item.connectionId);
  for (const entry of connections) {
    const targets = byConnection.get(entry.id);
    if (targets && entry.updates !== false) entry.delivery = targets.map(item => item.delivery).join(', ');
  }
  return { choices, connections, destinations, terminalUpdates: connections.some(item => item.channel === 'terminal'), notices: [callerAccess, ...assistantNotices] };
}

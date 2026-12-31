import { checklist } from './choice-list.mjs';
import { multiselect, text } from '@clack/prompts';
import { destinationReference, savedDestinations } from '../notifications/destination.mjs';
import { clients } from './assistant-clients.mjs';
import { callerAccess, selectedConnections } from './connections.mjs';
import { ask, chooseExplicit, output, prose, say } from './setup-prompts.mjs';

const phones = { linq: 'iMessage, RCS or SMS (Linq)', telegram: 'Telegram' };
const order = [...Object.keys(phones), ...Object.keys(clients), 'mcp'];

export function visitOrder(items) {
  const rank = item => order.indexOf(item.app ?? item.assistant?.app ?? item.channel);
  return items.toSorted((a, b) => rank(a) - rank(b));
}

function catalog(used) {
  const available = [];
  for (const [app, label] of Object.entries({ ...phones, ...clients })) {
    const channel = phones[app] ? app : app === 'a2a' ? 'a2a' : 'mcp';
    const base = channel !== 'mcp' || app === 'other' ? channel : 'mcp:' + app;
    const id = used.has(base) ? undefined : base;
    available.push({ id, label, channel, app: phones[app] ? undefined : app });
  }
  return available;
}

// Use Clack's non-selectable headings. Normalize the submitted set to
// displayed order before collecting credentials, regardless of key order.
// https://bomb.sh/docs/clack/packages/prompts/#group-multiselect
export async function additions(saved, edits, first) {
  const savedIds = new Set([...selectedConnections(saved).map(item => item.id),
    ...savedDestinations(saved.notifications).map(target => target.connectionId)]);
  const options = catalog(savedIds);
  const named = edits.channel.filter(id => id.includes(':') && !options.some(row => row.id === id))
    .map(id => ({ id, channel: id.split(':')[0], app: edits.assistants?.get(id)?.app }));
  let selected = edits.channel.filter(id => id !== 'terminal');
  for (;;) {
    const rows = [...options.filter(option => option.id), ...named];
    const groups = {};
    for (const { id, label, app } of rows) {
      const group = app ? 'Assistants' : 'Messaging';
      (groups[group] ??= []).push({ value: id, label: label ?? (app ? clients[app] + ' · ' + id : id) });
    }
    if (!first) groups.More = [{ value: 'add', label: 'Add another account or assistant' }];
    const answer = await ask(checklist('What would you like to connect?', groups, selected, output));
    selected = answer.filter(id => id !== 'add');
    if (!answer.includes('add')) {
      const visits = visitOrder(rows.filter(row => selected.includes(row.id)));
      const next = new Map();
      for (const { id, app } of visits) if (app) next.set(id, edits.assistants?.get(id) ?? { app });
      edits.assistants = next;
      if (visits.some(item => !item.app && !edits.channel.includes(item.id))) {
        prose('\n' + callerAccess);
        say('');
      }
      if (visits.length) prose('Setup order   ' + visits.map(item => item.label ?? item.id).join(' → '));
      return [...edits.channel.filter(id => id === 'terminal'), ...visits.map(item => item.id)];
    }
    const index = await chooseExplicit('Name a connection for', options.map(({ label }, i) => [String(i), label]));
    const { channel, app } = options[Number(index)];
    say('');
    const name = await ask(text({ output, message: 'Short name without private details, such as work',
      validate(value) {
        if (!/^[a-z0-9][a-z0-9_-]*$/.test(value ?? '')) return 'Use lowercase letters, digits, underscores or hyphens.';
        const id = channel + ':' + value;
        if (rows.some(item => item.id === id) || savedIds.has(id)) return 'Choose a different name.';
      } }));
    const id = channel + ':' + name;
    named.push({ id, channel, app });
    selected.push(id);
  }
}

export async function removals(saved, edits) {
  prose('Select the accounts to remove. Uncheck to undo. Save applies your choices.');
  const options = selectedConnections(saved).filter(item => item.channel !== 'terminal')
    .map(({ id, telegram, linq }) => ({ value: id, label: [id, telegram?.username && '@' + telegram.username,
      linq?.line ?? (id === 'linq' && saved.linq?.line)].filter(Boolean).join(' · ') }));
  say('');
  const removed = await ask(multiselect({ output, options, message: 'Remove on save?',
    initialValues: edits.remove?.filter(id => id !== 'terminal'), required: false }));
  return [...(edits.remove ?? []).filter(id => id === 'terminal'), ...removed];
}

// A line is selectable even before first contact. Its old references may
// narrow a legacy chat, so the host receiver checklist must not delete them.
export async function updateDestinations(saved, edits, connections) {
  const lines = connections.filter(item => item.channel === 'linq');
  const original = new Map(selectedConnections(saved).map(item => [item.id, item]));
  const hosts = savedDestinations(saved.notifications).filter(item => item.kind !== 'linq');
  if (lines.length) prose('Select a Linq line to stop updates for all chats on it. Replies stay available. Clear a line to restore updates.');
  prose('Uncheck to undo a change. Save applies your choices.');
  say('');
  const off = new Set(await ask(multiselect({ output, message: 'Turn off updates for which destinations?',
    options: [
      ...lines.map(({ id }) => {
        const line = edits.checked?.get(id)?.linq?.line ?? original.get(id)?.linq?.line ?? (id === 'linq' && saved.linq?.line);
        return { value: id, label: [id, line].filter(Boolean).join(' · ') };
      }),
      ...hosts.map(item => {
        const value = destinationReference(item);
        return { value, label: [item.connectionId, item.kind, value].filter(Boolean).join(' ') };
      }),
    ],
    initialValues: [...lines.filter(item => item.updates === false).map(item => item.id), ...(edits['remove-destination'] ?? [])],
    required: false,
  })));
  const restored = lines.filter(item => original.get(item.id)?.updates === false && !off.has(item.id));
  edits['restore-updates'] = restored.map(item => item.id);
  edits['withdraw-updates'] = lines.filter(item => original.get(item.id)?.updates !== false && off.has(item.id)).map(item => item.id);
  edits['remove-destination'] = [...off].filter(id => id.startsWith('destination:'));
}

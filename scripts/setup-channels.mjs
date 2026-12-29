import { multiselect, text } from '@clack/prompts';
import { destinationReference, savedDestinations } from '../notifications/destination.mjs';
import { callerAccess, choices, selectedConnections } from './connections.mjs';
import { ask, choose, output, say } from './setup-prompts.mjs';

const extras = choices.filter(item => item.channel !== 'terminal');

// Only proposals belong in the checklist. Saved accounts have an explicit
// removal action, even if the owner adds another account of the same type.
export async function additions(saved, edits, first) {
  const savedIds = new Set(selectedConnections(saved).map(item => item.id));
  let selected = edits.channel.filter(id => id !== 'terminal');
  say('↑/↓ to move · Space to select · Enter to continue or skip');
  for (;;) {
    const options = extras.filter(item => !savedIds.has(item.channel))
      .map(item => ({ value: item.channel, label: item.label }));
    for (const value of selected) if (value.includes(':')) options.push({ value, label: value });
    if (!first) options.push({ value: 'add', label: 'Add another account or assistant' });
    const answer = await ask(multiselect({ output, options, initialValues: selected,
      required: false, showInstructions: false, message: 'Select channels to set up' }));
    selected = answer.filter(id => id !== 'add');
    if (!answer.includes('add')) break;
    const channel = await choose('Name a connection for', extras.map(item => [item.channel, item.label]));
    const name = await ask(text({ output, message: 'Short name without private details, such as work',
      validate(value) {
        if (!/^[a-z0-9][a-z0-9_-]*$/.test(value ?? '')) return 'Use lowercase letters, digits, underscores or hyphens.';
        if (selected.includes(channel + ':' + value) || savedIds.has(channel + ':' + value)) return 'Choose a different name.';
      } }));
    selected.push(channel + ':' + name);
  }
  if (selected.some(id => !edits.channel.includes(id))) say(callerAccess);
  return [...edits.channel.filter(id => id === 'terminal'), ...selected];
}

export async function removals(saved, edits) {
  say('Select the accounts to remove. Uncheck to undo. Save applies your choices.');
  const options = selectedConnections(saved).filter(item => item.channel !== 'terminal')
    .map(({ id, telegram, linq }) => ({ value: id, label: [id, telegram?.username && '@' + telegram.username,
      linq?.line ?? (id === 'linq' && saved.linq?.line)].filter(Boolean).join(' · ') }));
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
  if (lines.length) say('Select a Linq line to stop updates for all chats on it. Replies stay available. Clear a line to restore updates.');
  say('Uncheck to undo a change. Save applies your choices.');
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

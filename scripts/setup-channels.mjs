import { multiselect, text } from '@clack/prompts';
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

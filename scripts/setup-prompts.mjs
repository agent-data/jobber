import { wrapTextWithPrefix } from '@clack/core';
import { choiceList, heading } from './choice-list.mjs';
import { command } from './setup-commands.mjs';
import { isCancel, multiselect, select, selectKey, spinner } from '@clack/prompts';
import { featureChoices, softwareOnly } from './setup-software.mjs';

export const output = process.stderr;
export const say = line => output.write(line + '\n');

// Wrap human-readable paragraphs only. Clack keeps whitespace on wrapped
// rows, so remove the carry-over space without changing deliberate indents.
// https://bomb.sh/docs/clack/packages/core/#layout-utilities
export function prose(text, stream = output) {
  const wrapped = wrapTextWithPrefix(stream, text, '', '', '',
    (line, index) => index ? line.trim() : line.trimEnd());
  return stream.write(wrapped + '\n');
}

// Keep a path or link intact even when it cannot fit beside its label.
// Commands and configuration blocks go straight to say() for copying.
export function field(label, value) {
  const row = label + value;
  if (!wrapTextWithPrefix(output, row, '').includes('\n')) return say(row);
  prose(label.trimEnd());
  return say(value);
}

export const section = title => say(heading(title) + '\n');
export const cancel = Symbol('cancel');
export async function ask(promise) {
  const value = await promise;
  if (isCancel(value) || value === null) throw cancel;
  return value;
}
// Use for a lookup or a grant. Focus alone cannot confirm the action.
export function chooseExplicit(message, choices, focus) {
  return ask(choiceList(message, choices, { focus }));
}
export function choose(message, choices, initialValue) {
  return ask(select({ output, message, initialValue, options: choices.map(([value, label]) => ({ value, label })) }));
}

// Clack 1.9 confirm renders the cancellation symbol as a struck-through
// "Yes", even when No was selected. Some terminals lose the strike-through.
// https://bomb.sh/docs/clack/packages/prompts/#select-by-key
export async function approve(message, defaultYes = false) {
  const answer = await selectKey({ output, message, options: defaultYes ? [
    { value: 'y', label: 'Yes (Enter)' }, { value: 'n', label: 'No' },
  ] : [
    { value: 'n', label: 'No (Enter)' }, { value: 'y', label: 'Yes' },
  ] });
  return isCancel(answer) ? answer : answer === undefined ? defaultYes : answer === 'y';
}

export function pickFeatures(initialValues, required) {
  return ask(multiselect({ output, message: 'Which features need software?', initialValues, required,
    options: featureChoices.map(item => ({ value: item.id, label: item.label })) }));
}

export function connectionSummary(item) {
  return item.id + '  Conversation · ' + item.conversation + '. Updates · ' + item.delivery + '.';
}

export function showSoftware(review) {
  for (const tool of review.software) {
    prose((tool.ready ? 'Reuse ' : 'Download ') + tool.label + '  ' + tool.features.map(item => item.label).join(', '));
    for (const item of tool.features) say(item.next);
  }
  if (review.downloads.length) prose('Software to install  ' + review.downloads.join(', '));
}

// Clack defaults to yes. A cancellation must preserve the same resume command
// as declining after a save. https://bomb.sh/docs/clack/packages/prompts/#confirmation
export async function approveDownloads(review) {
  if (review.services) {
    prose((review.services.installBeforeSave ? 'Settings unchanged. ' : 'Settings saved. ') + 'Software to install  ' + review.downloads.join(', '));
    for (const line of review.services.guidance) prose(line);
  } else showSoftware(review);
  say('');
  const answer = await approve('Install the listed software now?');
  return isCancel(answer) ? null : answer;
}

// --software-only works independently of settings, account and service checks.
export async function prepareSoftware(completed) {
  try {
    say('This leaves settings, accounts and running services alone.');
    say('');
    const feature = await pickFeatures([], true);
    const result = await softwareOnly({ feature }, completed, approveDownloads);
    if (result.status === 'software-ready' && !completed.length)
      say('Reuse ' + result.software.map(item => item.label).join(', '));
    return result;
  } catch (error) {
    if (error !== cancel) throw error;
    return { status: 'cancelled', next: `Setup cancelled. Resume with\n${command('setup', '--software-only')}` };
  }
}

// Clack 1.9 interrupts progress on SIGINT or SIGTERM. A provider can wrap
// an aborted request in its own error or even resolve after cancellation.
// https://bomb.sh/docs/clack/packages/prompts/#spinner
export async function channelCheck(message, read) {
  const controller = new AbortController();
  const progress = spinner({ output, accessible: true, onCancel: () => controller.abort() });
  progress.start(message + ' · Ctrl+C cancels setup');
  try {
    return await read(controller.signal);
  } finally {
    progress.clear();
    if (controller.signal.aborted) throw cancel;
  }
}

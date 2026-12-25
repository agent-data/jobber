import { confirm, isCancel, multiselect, select } from '@clack/prompts';
import { featureChoices, softwareOnly } from './setup-software.mjs';

export const output = process.stderr;
export const say = line => output.write(line + '\n');
export const cancel = Symbol('cancel');
export async function ask(promise) {
  const value = await promise;
  if (isCancel(value) || value === null) throw cancel;
  return value;
}
export function choose(message, choices, initialValue) {
  return ask(select({ output, message, initialValue, options: choices.map(([value, label]) => ({ value, label })) }));
}

export function pickFeatures(initialValues, required) {
  return ask(multiselect({ output, message: 'Which features need software?', initialValues, required,
    options: featureChoices.map(item => ({ value: item.id, label: item.label })) }));
}

export function showSoftware(review) {
  for (const tool of review.software) {
    say((tool.ready ? 'Reuse ' : 'Download ') + tool.label + '  ' + tool.features.map(item => item.label).join(', '));
    for (const item of tool.features) say(item.next);
  }
  if (review.downloads.length) say('Software to install  ' + review.downloads.join(', '));
}

// Clack defaults to yes. A cancellation must preserve the same resume command
// as declining after a save. https://bomb.sh/docs/clack/packages/prompts/#confirmation
export async function approveDownloads(review) {
  if (review.services) {
    say('Settings saved. Software to install  ' + review.downloads.join(', '));
    for (const line of review.services.guidance) say(line);
  } else showSoftware(review);
  const answer = await confirm({ output, message: 'Install the listed software now?', initialValue: false });
  return isCancel(answer) ? null : answer;
}

// Keep this first question independent of settings, account and service checks.
export async function beginWizard(completed, reviewCommand) {
  try {
    const scope = await choose('Set up Jobber', [
      ['setup', 'Set up or change Jobber'],
      ['software', 'Prepare software only for a private Linq or OpenCode check'],
    ]);
    if (scope === 'setup') return;
    say('This leaves settings, accounts and running services alone.');
    const feature = await pickFeatures([], true);
    const result = await softwareOnly({ feature }, completed, reviewCommand, approveDownloads);
    if (result.status === 'software-ready' && !completed.length)
      say('Reuse ' + result.software.map(item => item.label).join(', '));
    return result;
  } catch (error) {
    if (error !== cancel) throw error;
    return { status: 'cancelled', next: 'Setup cancelled. Resume with\nnpm run setup' };
  }
}

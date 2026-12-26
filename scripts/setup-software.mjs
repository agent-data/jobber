import { contactInstructions, inspectLinq, prepareLinq } from './optional-software.mjs';
import { softwareCommand } from './setup-commands.mjs';
import { linqInputs } from './linq-settings.mjs';

export const featureChoices = [
  { id: 'linq-contacts', tool: 'linq', label: 'Check contacts on a shared Linq line',
    next: 'Check your shared-line contacts in your own terminal before connecting the line. See docs/linq.md.' },
  { id: 'linq-listener', tool: 'linq', label: 'Receive messages with a local Linq listener',
    next: 'Choose your Linq line and direct chat privately in setup. Check the listener after startup. See docs/linq.md.' },
];

export function softwareReview({ feature = [], connections = [], selected, install = [] }) {
  const tasks = new Set(feature);
  // A named line can share an API key, never a signing secret. Keep a saved
  // manual line manual even while its owner restores the secret. See docs/linq.md.
  if (connections.some(({ channel, id, listenerMode }) => channel === 'linq' &&
      (listenerMode === 'local' || (!listenerMode && selected.has(id))) &&
      !process.env[linqInputs(id).secret]?.trim())) tasks.add('linq-listener');
  const ids = [...tasks];
  const features = ids.map(id => featureChoices.find(item => item.id === id));
  const software = features.length ? [{ ...inspectLinq({ features: ids }), features }] : [];
  const downloads = [...install, ...software.filter(item => !item.ready).map(item => item.label)];
  return { featureChoices, software, downloads };
}

export async function downloadConsent(review, approved, prompt, next) {
  if (approved) return;
  const choice = await prompt?.(review);
  if (choice === true) return;
  if (choice === null) return { ...review, status: 'cancelled', next: 'Setup cancelled. ' + next };
  return { ...review, status: 'needs-install', next };
}

export function installSoftware(software, completed, resume) {
  const [cli] = software;
  if (!cli || cli.ready) return;
  try {
    const result = prepareLinq();
    cli.ready = true;
    if (!result.reused) completed.push(cli.label);
  } catch (error) {
    error.software = software;
    error.resume = resume;
    throw error;
  }
}

export async function softwareOnly({ feature, install }, completed, approveInstall) {
  const review = softwareReview({ feature });
  if (review.downloads.length) {
    const resume = 'To approve only these downloads, run\n' + softwareCommand(feature) + ' --install';
    const pending = await downloadConsent(review, install, approveInstall, resume);
    if (pending) return pending;
    installSoftware(review.software, completed, resume);
    review.downloads = [];
  }
  return { ...review, status: 'software-ready',
    next: review.software.flatMap(item => item.features.map(task =>
      task.id === 'linq-contacts' ? contactInstructions() : task.next)).join('\n') };
}

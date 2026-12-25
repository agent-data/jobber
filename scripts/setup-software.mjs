import { inspectSoftware, prepareSoftware } from './optional-software.mjs';
import { linqInputs } from './linq-settings.mjs';

export const featureChoices = [
  { id: 'linq-contacts', tool: 'linq', label: 'Check contacts on a shared Linq line',
    next: 'Check your shared-line contacts in your own terminal before connecting the line. See docs/linq.md.' },
  { id: 'linq-listener', tool: 'linq', label: 'Receive messages with a local Linq listener',
    next: 'Choose your Linq line and direct chat privately in setup. Check the listener after startup. See docs/linq.md.' },
  { id: 'opencode-updates', tool: 'opencode', label: 'Receive updates in an OpenCode session',
    next: 'Verify the intended existing session privately. See skills/jobber-setup/references/opencode-notifications.md.' },
];

export function featureFlags(features) {
  return [...new Set(features)].map(id => ' --feature ' + id).join('');
}

export async function softwareReview({ feature = [], connections = [], destinations = [], install = [] }) {
  const tasks = new Set(feature);
  // A named line can share an API key, never a signing secret. Keep a saved
  // manual line manual even while its owner restores the secret. See docs/linq.md.
  if (connections.some(({ channel, id, linq }) => channel === 'linq' &&
      !linq?.manual && !process.env[linqInputs(id).secret]?.trim())) tasks.add('linq-listener');
  // An MCP caller and a saved update receiver have independent lifetimes.
  if (destinations.some(item => item.kind === 'opencode')) tasks.add('opencode-updates');
  const requested = [...tasks].map(id => featureChoices.find(item => item.id === id));
  const software = [];
  for (const [tool, features] of Map.groupBy(requested, item => item.tool))
    software.push({ ...await inspectSoftware(tool), features });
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

export async function installSoftware(software, completed, resume) {
  for (const item of software) {
    if (item.ready) continue;
    try {
      const result = await prepareSoftware(item.id);
      item.ready = true;
      if (!result.reused) completed.push(item.label);
    } catch (error) {
      error.software = software;
      error.resume = resume;
      throw error;
    }
  }
}

export async function softwareOnly({ feature, install }, completed, reviewCommand, approveInstall) {
  const review = await softwareReview({ feature });
  if (review.downloads.length) {
    const resume = 'To approve only these downloads, run\n' + reviewCommand + ' --software-only' + featureFlags(feature) + ' --install';
    const pending = await downloadConsent(review, install, approveInstall, resume);
    if (pending) return pending;
    await installSoftware(review.software, completed, resume);
    review.downloads = [];
  }
  return { ...review, status: 'software-ready',
    next: review.software.flatMap(item => item.features.map(task => task.next)).join(' ') };
}

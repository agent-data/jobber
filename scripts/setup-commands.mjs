import { resolve } from 'node:path';

// Keep the same installer, checkout and private home even outside the project.
// Bash single quotes cannot contain a quote. Close, escape it and reopen.
// https://www.gnu.org/software/bash/manual/html_node/Single-Quotes.html
export function ownerCommand(home, operation = 'setup') {
  const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";
  const app = resolve(import.meta.dirname, '..');
  const selected = 'JOBBER_HOME=' + quote(home);
  if (operation === 'setup') return selected + ' bash ' + quote(resolve(app, 'setup.sh'));
  // Use the Node executable that actually opened this wizard, even when the
  // owner has no compatible system Node. https://nodejs.org/api/process.html#processexecpath
  return '(cd -- ' + quote(app) + ' && ' + selected + ' ' + quote(process.execPath) +
    ' scripts/jobber.mjs ' + quote(operation) + ')';
}

// https://docs.npmjs.com/cli/v11/commands/npm-run/#description
export const reviewCommand = 'npm run --silent setup -- --json';

export function featureFlags(features) {
  return [...new Set(features)].map(id => ' --feature ' + id).join('');
}

export function softwareCommand(features) {
  return reviewCommand + ' --software-only' + featureFlags(features);
}

import { resolve } from 'node:path';

// Bash single quotes cannot contain a quote. Close, escape it and reopen.
// https://www.gnu.org/software/bash/manual/html_node/Single-Quotes.html
export const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";

// The installer checks the incoming PATH before restoring private tools.
// Only fixed command names and validated option values belong in these hints.
const entry = process.env.JOBBER_ENTRY;
export function command(operation, options = '', silent = false) {
  // Only the launcher selects the installation for uninstall. See docs/terminal.md.
  if (!entry && operation === 'uninstall') return ['./scripts/jobber', operation, options].filter(Boolean).join(' ');
  if (!entry) return 'npm run ' + (silent ? '--silent ' : '') + operation + (options ? ' -- ' + options : '');
  const prefix = entry === 'jobber' ? entry : quote(entry);
  return [prefix, operation === 'connect' ? '' : operation, options].filter(Boolean).join(' ');
}

// Keep the same installer, checkout and private home even outside the project.
export function ownerCommand(home, operation = 'setup') {
  if (entry) return command(operation);
  const app = resolve(import.meta.dirname, '..');
  const selected = 'JOBBER_HOME=' + quote(home);
  if (operation === 'setup') return selected + ' bash ' + quote(resolve(app, 'setup.sh'));
  // Use the Node executable that actually opened this wizard, even when the
  // owner has no compatible system Node. https://nodejs.org/api/process.html#processexecpath
  return '(cd -- ' + quote(app) + ' && ' + selected + ' ' + quote(process.execPath) +
    ' scripts/jobber.mjs ' + quote(operation) + ')';
}

// https://docs.npmjs.com/cli/v11/commands/npm-run/#description
export const reviewCommand = command('setup', '--json', true);

export function featureFlags(features) {
  return [...new Set(features)].map(id => ' --feature ' + id).join('');
}

export function softwareCommand(features) {
  return reviewCommand + ' --software-only' + featureFlags(features);
}

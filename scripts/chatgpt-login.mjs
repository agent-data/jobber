import { command } from './setup-commands.mjs';
import { spinner } from '@clack/prompts';
import { chatGptRecovery } from '../models/chatgpt.mjs';

// Only terminal output includes the selected launcher's local path. The
// shared model discovery result also reaches an Eve conversation.
export const loginStep = `Run ${command('models', 'login')}.`;

export const chatGptSetup = `ChatGPT uses your eligible plan. Access is unchecked. Sign in privately with ${command('models', 'login')}. ` +
  'Codex handles sign-in if installed. Otherwise Eve needs an unlocked login Keychain on macOS or /usr/bin/secret-tool, session D-Bus and an unlocked Secret Service keyring on Linux. ' +
  `Run ${command('models', 'list --provider chatgpt')} to refresh account models. This may renew your session.`;

// Eve unrefs Codex and its streams. Keep the CLI's progress task running
// through the account operation, even for piped JSON. Use plain stderr lines
// so progress cannot erase a login URL. See docs/model-controls.md.
export async function accountProgress(message, operation, signal) {
  const controller = new AbortController();
  const interrupted = Promise.withResolvers();
  const progress = spinner({ output: process.stderr, accessible: true, signal, onCancel() {
    const reason = new Error(`Interrupted. Check ChatGPT access with ${command('models', 'list --provider chatgpt')}.`);
    reason.name = 'AbortError';
    controller.abort(reason);
    // Codex's initial account check has no signal and cannot keep Node alive.
    interrupted.reject(reason);
  } });
  progress.start(message);
  try {
    return await Promise.race([operation(controller.signal), interrupted.promise]);
  } finally {
    progress.clear();
  }
}

// Only the owner's terminal can receive browser URLs or device codes. Eve
// chooses the credential owner and handles renewal. See docs/model-controls.md.
export async function login() {
  if (!process.stdin.isTTY || !process.stderr.isTTY)
    throw new Error(`Use your own private terminal to sign in with ${command('models', 'login')}.`);
  const { ensureChatGptAuth } = await import(new URL('dist/src/setup/flows/chatgpt-auth.js', import.meta.resolve('eve/package.json')));
  return accountProgress('Checking ChatGPT sign-in', async signal => {
    try {
      await ensureChatGptAuth({ signal, log: line => process.stderr.write(line + '\n') });
      return { status: 'signed-in', next: `Run ${command('models', 'list --provider chatgpt')}. Model access and inference are unverified.` };
    } catch (error) {
      signal.throwIfAborted();
      throw new Error(chatGptRecovery(error) + ' ' + loginStep);
    }
  });
}

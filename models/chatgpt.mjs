export const chatGptSetup = 'ChatGPT uses your eligible plan. Access is unchecked. Sign in privately with npm run models -- login. ' +
  'Codex handles sign-in if installed. Otherwise Eve needs an unlocked login Keychain on macOS or /usr/bin/secret-tool, session D-Bus and an unlocked Secret Service keyring on Linux. ' +
  'Run npm run models -- list --provider chatgpt to refresh account models. This may renew your session.';

// Never return raw login errors or provider responses to a conversation.
// These classifications follow Eve's credential owners in docs/model-controls.md.
export function chatGptRecovery(error) {
  let reason = 'Check your connection and eligibility for ChatGPT plan usage.';
  if (error.message?.includes('OS secret store'))
    reason = 'Eve cannot use the OS credential store. Unlock the login Keychain on macOS. On Linux check /usr/bin/secret-tool, session D-Bus and an unlocked Secret Service keyring.';
  else if (error.message?.includes('not signed in to Codex'))
    reason = 'You are not signed in to Codex with ChatGPT.';
  else if (error.message?.includes('subscription is not signed in'))
    reason = 'Sign in to ChatGPT on this computer.';
  else if (error.message?.includes('login expired or was revoked'))
    reason = 'Your ChatGPT login expired or was revoked.';
  else if (error.message?.includes('Codex'))
    reason = 'Check the installed Codex CLI and sign in to ChatGPT with Codex.';
  else if (error.message?.includes('device code authorization'))
    reason = 'Enable device code authorization in ChatGPT Settings under Security or ask your workspace administrator.';
  return 'ChatGPT connection unavailable. ' + reason + ' In your private terminal, run npm run models -- login and retry.';
}

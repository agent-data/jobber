import { confirm } from '@clack/prompts';
import { privateInput } from '../models/direct-endpoints.mjs';
import { envPath } from './settings.mjs';
import { credentialHelp } from './setup-guidance.mjs';
import { ask, cancel, choose, output, say } from './setup-prompts.mjs';

// The SDK owns searches. 0.3.0 has no basic account method. Only the
// documented service has this contract. See docs/storage.md#private-input.
async function checkSearchKey() {
  const base = process.env.AGENT_DATA_BASE_URL;
  if (base && base.replace(/\/$/, '') !== 'https://agent-data.motie.dev') {
    say('Custom agent-data server. Access remains unchecked.');
    return;
  }
  for (;;) {
    say('Checking agent-data access…');
    let rejected = false;
    try {
      const response = await fetch('https://agent-data.motie.dev/api/v1/account', {
        headers: { Authorization: 'Bearer ' + privateInput('AGENT_DATA_API_KEY') },
        redirect: 'error', signal: AbortSignal.timeout(10000),
      });
      if (response.ok) {
        const { authenticated } = await response.json();
        if (authenticated === true) {
          say('agent-data accepted the key.');
          return;
        }
        rejected = authenticated === false;
      } else {
        rejected = response.status === 401 || response.status === 403;
        await response.body?.cancel();
      }
    } catch {
      // Never display a transport error, account data or a response body.
    }
    const action = await choose(rejected ? 'agent-data did not accept this key.' : 'Couldn’t check agent-data access.', rejected
      ? [['replace', 'Enter a different key'], ['retry', 'Retry after activation']]
      : [['retry', 'Retry'], ['continue', 'Continue unchecked'], ['replace', 'Enter a different key']]);
    if (action !== 'retry') return action;
  }
}

// Called only at a credential prompt. Neither review nor save touches accounts.
export async function accountKey(inputs, name, service, replace = false) {
  const source = inputs.source(name);
  if (!replace && (source === 'file' || source === 'entered')) return;
  const search = name === 'AGENT_DATA_API_KEY';
  const label = service + ' API key';
  if (search) say('agent-data');
  say('Jobber will save it in ' + envPath + '. Keys are stored in plaintext.');
  if (search) say('Press Enter to check access with agent-data. No search will run.');
  for (;;) {
    const reuse = !replace && source === 'environment' && privateInput(name)?.trim() &&
      await ask(confirm({ output, message: 'Use your existing ' + label + '? [Y/n]', initialValue: true }));
    if (!reuse) say(credentialHelp[name]);
    if (!await inputs.collect(name, { wizard: true, message: label, reuse, replace: true })) throw cancel;
    if (!search || await checkSearchKey() !== 'replace') return;
    replace = true;
  }
}

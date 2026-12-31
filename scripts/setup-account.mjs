import { confirm } from '@clack/prompts';
import { privateInput, publicBase } from '../models/direct-endpoints.mjs';
import { connectionFields, envPath } from './settings.mjs';
import { credentialHelp } from './setup-guidance.mjs';
import { ask, cancel, chooseExplicit, output, say, section } from './setup-prompts.mjs';

// The SDK owns searches. 0.3.0 has no basic account method. Only the
// documented service has this contract. See docs/storage.md#private-input.
async function checkSearchKey() {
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
    const action = await chooseExplicit(rejected ? 'agent-data did not accept this key.' : 'Couldn’t check agent-data access.', rejected
      ? [['replace', 'Enter a different key'], ['retry', 'Retry after activation']]
      : [['retry', 'Retry'], ['continue', 'Continue unchecked'], ['replace', 'Enter a different key']]);
    if (action !== 'retry') return action;
  }
}

// Called only at a credential prompt. Neither review nor save touches accounts.
export async function accountKey(inputs, name, service, replace = false) {
  const source = inputs.source(name);
  if (!replace && (source === 'file' || source === 'entered')) return;
  if (name === 'AWS_BEARER_TOKEN_BEDROCK' || name === 'JOBBER_MEMORY_AWS_BEARER_TOKEN_BEDROCK') {
    say('Enter a long-term Bedrock API key. For short-lived credentials, choose an AWS profile instead.');
    replace = true;
  }
  const search = name === 'AGENT_DATA_API_KEY';
  if (search) {
    section('agent-data');
    say('Jobber uses agent-data to find current job openings.');
  }
  const label = service + ' API key';
  const base = connectionFields[name]?.find(field => field.includes('URL') && privateInput(field));
  const address = base && privateInput(base);
  const custom = address && (search ? address.replace(/\/$/, '') !== 'https://agent-data.motie.dev'
    : !publicBase(name.split('_')[0].toLowerCase(), address));
  if (!search || source === 'environment')
    say('Jobber saves keys in plaintext in ' + envPath + '.');
  if (custom) say('Use a key for the server in ' + base + '. Check it privately. Jobber saves this address with the key.');
  for (;;) {
    const reuse = !replace && source === 'environment' && privateInput(name)?.trim() &&
      await ask(confirm({ output, message: 'Use your existing ' + label + '? [Y/n]', initialValue: true }));
    if (!custom && !reuse && credentialHelp[name]) say(credentialHelp[name]);
    if (!await inputs.collect(name, { wizard: true, message: label, reuse, replace: true })) throw cancel;
    if (search && custom) say('Custom agent-data server. Access remains unchecked.');
    if (!search || custom || await checkSearchKey() !== 'replace') return;
    replace = true;
  }
}

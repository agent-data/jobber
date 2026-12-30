import { command } from './setup-commands.mjs';
import { hostname, machine, release } from 'node:os';
import { resolve } from 'node:path';
import { home } from './settings.mjs';

// Offer the same account routes in structured review and beside masked input.
// @agent-data/sdk 0.3.0 README, line 15, and https://docs.agent-data.dev/usage/
export const credentialHelp = {
  OPENAI_API_KEY: 'OpenAI API billing is separate from ChatGPT. Get a key at https://platform.openai.com/api-keys',
  GOOGLE_GENERATIVE_AI_API_KEY: 'Use a Gemini API key from https://aistudio.google.com/apikey',
  OPENROUTER_API_KEY: 'Get an OpenRouter API key at https://openrouter.ai/settings/keys',
  ANTHROPIC_API_KEY: 'Use a workspace-scoped Developer key. Jobber sends no workspace ID. Get a key at https://platform.claude.com/docs/en/get-api-key',
  AI_GATEWAY_API_KEY: 'Vercel AI Gateway uses credits. Get a key at https://vercel.com/docs/ai-gateway/authentication-and-byok#set-up-an-api-key',
  AGENT_DATA_API_KEY: 'Get your API key at https://agent-data.motie.dev/settings/account#api-key',
};
export const privateEntry = 'Enter keys only in your own private terminal. Jobber saves them as plaintext in your private .env.';

// Authenticated startup initializes the heartbeat. Live status verifies the saved schedule.
// See ../scheduling/DAILY-WAKE-UP.md and ../docs/heartbeat-costs.md.
export function heartbeatGuidance(timezone) {
  return [
    'A new heartbeat runs every four hours in ' + (timezone || 'the time zone you choose') +
      '. Saved timing, pauses and removal are preserved. Check actual status after startup.',
    'Quiet checks can cost money. Ask Jobber to pause the heartbeat or stop Jobber to prevent future starts.',
  ];
}

// OS machine type and Node's target can differ. npm's user agent is optional.
// https://nodejs.org/api/os.html#osmachine · https://nodejs.org/api/process.html#processarch
// https://docs.npmjs.com/cli/v11/using-npm/config/#user-agent
export function setupGuidance(values, services, downloads) {
  const host = { name: hostname(), platform: process.platform, release: release(), machine: machine(),
    node: process.version, nodeArchitecture: process.arch,
    npm: process.env.npm_config_user_agent?.match(/^npm\/([0-9.]+)/)?.[1],
    checkout: resolve(import.meta.dirname, '..'), home, workspace: values.workspace };
  const guidance = [
    `Use a computer you can keep awake. This is ${host.name} (${host.platform} kernel ${host.release}, ${host.machine}).`,
    `Node ${host.node} (${host.nodeArchitecture}), npm ${host.npm ?? 'version unknown'}. Use Node 24+ on a POSIX host. Tested with npm 11.`,
    'For Windows, run Jobber in a WSL2 Linux terminal. Keep the distribution running for background work. See README.md for platform checks.',
    'Checkout  ' + host.checkout, 'Private home  ' + host.home, 'Workspace  ' + host.workspace,
    // Host access and shared conversation data: ../docs/storage.md#paths-and-access
    'Saving updates config.json in your private home and adds notification-preferences.md to your workspace if missing.',
    'Trusted callers can use your files outside the workspace, run commands and access the network. Choose each assistant by name in the wizard for private registration. Assistant updates need a separate receiver.',
    'Verify a conversation and a visible update separately after startup. Each can work without the other.',
    'Your model receives prompts and tool context. ChatGPT plan usage and API billing are separate. Gateway uses credits.',
    ...(!values.models.main || values.models.main.provider === 'chatgpt' ?
      [`ChatGPT  Sign in on this computer with ${command('models', 'login')} in your private terminal.`] : []),
    credentialHelp.OPENAI_API_KEY,
    credentialHelp.ANTHROPIC_API_KEY,
    credentialHelp.AI_GATEWAY_API_KEY,
    'A separate AGENT_DATA_API_KEY is required. ' + credentialHelp.AGENT_DATA_API_KEY,
    'Phone services process contacts and messages. Messaging can incur charges.',
    'Linq  https://docs.linqapp.com/channel/imessage/getting-started/authentication/',
    'Telegram  https://core.telegram.org/bots/tutorial#obtain-your-bot-token',
    privateEntry,
    'Required Hindsight receives conversation content and saved job evidence. Local retrieval can still use paid memory generation.',
    services.managed ? 'Managed Hindsight runs locally. Its memory provider can charge for processing conversations and job evidence.'
      : 'External Hindsight is selected. Its operator controls storage, model access and billing.',
    ...services.guidance,
    ...(downloads.length ? ['Software to install  ' + downloads.join(', ')] : []),
    ...(services.issue ? [services.issue] : []),
    ...heartbeatGuidance(values.scheduling.timezone),
  ];
  return { host, guidance };
}

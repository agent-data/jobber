import { hostname, machine, release } from 'node:os';
import { resolve } from 'node:path';
import { home } from './settings.mjs';

// OS machine type and Node's target can differ. npm's user agent is optional.
// https://nodejs.org/api/os.html#osmachine · https://nodejs.org/api/process.html#processarch
// https://docs.npmjs.com/cli/v11/using-npm/config/#user-agent
export function setupGuidance(values, services) {
  const host = { name: hostname(), platform: process.platform, release: release(), machine: machine(),
    node: process.version, nodeArchitecture: process.arch,
    npm: process.env.npm_config_user_agent?.match(/^npm\/([0-9.]+)/)?.[1],
    checkout: resolve(import.meta.dirname, '..'), home, workspace: values.workspace };
  const guidance = [
    `Use a computer you can keep awake. This is ${host.name} (${host.platform} kernel ${host.release}, ${host.machine}).`,
    `Node ${host.node} (${host.nodeArchitecture}), npm ${host.npm ?? 'version unknown'}. Use Node 24+ on a POSIX host. Tested with npm 11.`,
    'Startup and restart were checked on Apple silicon macOS 15.5. Emulated Linux x64 reached setup and build on Node 24. Native Linux and Linux startup remain unverified.',
    'Checkout  ' + host.checkout, 'Private home  ' + host.home, 'Workspace  ' + host.workspace,
    // Host access and shared conversation data: ../docs/storage.md#paths-and-access
    'Saving updates config.json in your private home and adds notification-preferences.md to your workspace if missing.',
    'Trusted callers can use your files outside the workspace, run commands and access the network. Register assistants separately. Updates need a destination.',
    'Verify a conversation and a visible update separately after startup. Each can work without the other.',
    'Your model receives prompts and tool context. ChatGPT plan usage and API billing are separate. Gateway uses credits.',
    'ChatGPT  Sign in on this computer with npm run models -- login in your private terminal.',
    'OpenAI  https://platform.openai.com/api-keys',
    'Anthropic  https://platform.claude.com/docs/en/get-api-key',
    'Vercel AI Gateway  https://vercel.com/docs/ai-gateway/authentication-and-byok#set-up-an-api-key',
    'Preparing a personal installation requires a separate AGENT_DATA_API_KEY from https://agent-data.motie.dev/',
    'Search criteria go to agent-data. Search and messaging can incur charges. Phone services process contacts and messages.',
    'Linq  https://docs.linqapp.com/channel/imessage/getting-started/authentication/',
    'Telegram  https://core.telegram.org/bots/tutorial#obtain-your-bot-token',
    'Enter keys only in your own private terminal. Jobber saves them as plaintext in .env. Shell values take precedence.',
    'Required Hindsight receives conversation content and saved job evidence. Local retrieval can still use paid memory generation.',
    services.managed ? 'Managed Hindsight runs locally. Choose ChatGPT with separate plan permission, a provider such as OpenAI or Anthropic with its own API billing, or an external Hindsight service.'
      : 'External Hindsight is selected. Its operator controls storage, model access and billing.',
    ...services.guidance,
    ...(services.install.length ? ['Software to install  ' + services.install.join(', ')] : []),
    ...(services.issue ? [services.issue] : []),
    // Timing and charge evidence: ../docs/heartbeat-costs.md
    `A new heartbeat runs every four hours in ${values.scheduling.timezone || 'the time zone you choose'}. Saved timing, pauses and removal are preserved.`,
    'Quiet checks can cost money. Ask Jobber to pause the heartbeat or stop Jobber to prevent future starts. See docs/heartbeat-costs.md.',
  ];
  return { host, guidance };
}

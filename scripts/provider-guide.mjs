// Generate the owner-facing list from the same role IDs as the picker.
// Run during dependency review. See docs/provider-connections.md.
import { connections } from '../models/connections.mjs';

function chat({ client, id }) {
  if (!client) return '—';
  const method = client === 'gateway' ? 'Gateway'
    : client === '@openrouter/ai-sdk-provider' ? 'Community'
    : client === '@ai-sdk/openai-compatible' || client === '@ai-sdk/open-responses' ? 'Compatible'
    : 'Native';
  return method + ' `' + id + '`';
}

function memory({ memory, hindsight }) {
  if (!memory) return '—';
  const method = ['litellm', 'litellmrouter', 'bedrock'].includes(hindsight) ? 'LiteLLM'
    : ['openai', 'lmstudio'].includes(hindsight) && memory !== hindsight ? 'Compatible'
    : 'Named';
  return method + ' `' + memory + '`';
}

console.log(`# Model providers

Search by name in [setup](model-controls.md#provider-discovery-and-exact-ids). You can use different providers for chat and [managed memory](managed-memory.md#choosing-a-connection). A dash means you need another connection for that role. ChatGPT needs a separate sign-in for each role.

**Chat** includes scheduled work and both reviews by default. Native uses the provider’s AI SDK client, including Eve’s direct helpers. OpenRouter uses a community adapter. A compatible connection uses a shared API format at the selected service. For example, xAI handles Grok requests for both roles with an xAI key.

**Memory** uses a named Hindsight client, a compatible endpoint or the LiteLLM library. Check [where requests go](provider-connections.md) before sharing credentials. A model available through a gateway or router can have different access terms from a direct account.

The IDs below are for [structured setup](../skills/jobber-setup/references/local-setup.md#create-personal-configuration). Use the chat ID for \`--provider\` and the memory ID for \`--memory-provider\`. Choose a model separately. Listing a connection here doesn’t verify your account or [model capabilities](model-controls.md#provider-discovery-and-exact-ids).

| Provider and access | Chat | Managed memory |
| --- | --- | --- |`);
const routes = Object.values(connections).sort((a, b) =>
  a.name.localeCompare(b.name, 'en') || a.access.localeCompare(b.access, 'en'));
for (const route of routes) {
  console.log(`| ${route.name} (${route.access}) | ${chat(route)} | ${memory(route)} |`);
}

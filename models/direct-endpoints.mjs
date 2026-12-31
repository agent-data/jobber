// Public bases in the installed AI SDK providers. See docs/model-controls.md.
export const directBases = { openai: 'https://api.openai.com/v1', anthropic: 'https://api.anthropic.com/v1' };

export function publicBase(provider, base) {
  if (base === undefined) return true;
  const url = base.replace(/\/$/, '');
  return url === directBases[provider] || (provider === 'anthropic' && url === 'https://api.anthropic.com');
}

// The account transport reads OPENAI_BASE_URL too. Resolve a custom pair
// once at process startup, never around a request. Keep generic variables
// safe for Codex and give only the explicit SDK instance the custom pair.
// See docs/model-controls.md#custom-openai-connections.
// Empty inherited fields shield absent AWS redirects from Eve's project
// files. The Bedrock SDK treats an empty endpoint as an actual URL, so
// restore absence at startup before any client reads it. See provider-connections.md.
for (const field of ['AWS_ENDPOINT_URL_BEDROCK_RUNTIME', 'AWS_ENDPOINT_URL', 'AWS_LOGIN_CACHE_DIRECTORY',
  'AWS_CONFIG_FILE', 'AWS_SHARED_CREDENTIALS_FILE', 'AZURE_CONFIG_DIR', 'AZURE_TENANT_ID', 'AZURE_SUBSCRIPTION_ID']) {
  if (process.env[field] === '') delete process.env[field];
}

let custom;
export function configureOpenAI() {
  const { OPENAI_BASE_URL, OPENAI_API_KEY } = process.env;
  if (publicBase('openai', OPENAI_BASE_URL)) return;
  custom = { OPENAI_BASE_URL, OPENAI_API_KEY };
  process.env.OPENAI_BASE_URL = directBases.openai;
  delete process.env.OPENAI_API_KEY;
}

// Eve start passes this handoff through to the built application. Consume it
// before the app uses either connection or spawns a local credential owner.
if (process.env.JOBBER_OPENAI_BASE_URL) {
  custom = { OPENAI_BASE_URL: process.env.JOBBER_OPENAI_BASE_URL, OPENAI_API_KEY: process.env.JOBBER_OPENAI_API_KEY };
  process.env.JOBBER_OPENAI_BASE_URL = process.env.JOBBER_OPENAI_API_KEY = '';
}

export function privateInput(name) {
  return custom && Object.hasOwn(custom, name) ? custom[name] : process.env[name];
}

export function setPrivateInput(name, value) {
  if (custom && name === 'OPENAI_API_KEY') custom[name] = value;
  else if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

export function openAIEnvironment() {
  return custom ?? {};
}

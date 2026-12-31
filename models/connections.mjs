import { directBases, privateInput } from './direct-endpoints.mjs';

// One identity per service, protocol and access method. Memory IDs are
// Jobber settings. Only Hindsight's launcher needs the underlying client.
// See docs/provider-connections.md for authorization and upgrade checks.
function sdk(name, module, factory, key, url, options = {}) {
  return { name, client: '@ai-sdk/' + module, factory, key, url, ...options };
}

function lite(prefix) {
  return { hindsight: 'litellm', prefix: prefix + '/' };
}

function aws(id, name, module, factory, options = {}) {
  const claude = module === 'anthropic-aws';
  const key = claude ? 'ANTHROPIC_AWS_API_KEY' : 'AWS_BEARER_TOKEN_BEDROCK';
  const required = claude ? ['AWS_REGION', 'ANTHROPIC_AWS_WORKSPACE_ID'] : ['AWS_REGION'];
  const fields = module === 'amazon-bedrock' || module === 'amazon-bedrock/anthropic'
    ? ['AWS_ENDPOINT_URL_BEDROCK_RUNTIME', 'AWS_ENDPOINT_URL'] : [];
  const common = { cloud: 'aws', catalog: claude ? 'manual' : module.endsWith('/mantle') ? 'mantle' : 'bedrock', ...options };
  return {
    [id]: sdk(name, module, factory, undefined, undefined, {
      ...common, auth: 'profile', access: 'AWS profile', required: [...required, 'AWS_PROFILE'],
      fields: [...fields, 'AWS_CONFIG_FILE', 'AWS_SHARED_CREDENTIALS_FILE', 'AWS_LOGIN_CACHE_DIRECTORY'],
    }),
    [id + '-key']: sdk(name, module, factory, key, undefined, { ...common, auth: 'aws-key', required, fields }),
  };
}

function vertex(name, suffix, factory, options = {}) {
  return sdk(name, 'google-vertex' + suffix, factory, undefined, undefined, {
    cloud: 'google', auth: 'adc', access: 'Google Cloud credentials', catalog: 'vertexai',
    required: ['GOOGLE_VERTEX_PROJECT', 'GOOGLE_VERTEX_LOCATION'], fields: ['GOOGLE_APPLICATION_CREDENTIALS', 'CLOUDSDK_CONFIG', 'GOOGLE_CLOUD_QUOTA_PROJECT'], ...options,
  });
}

function compatible(name, key, url, hindsight, options = {}) {
  return sdk(name, 'openai-compatible', 'createOpenAICompatible', key, url,
    { auth: 'compatible', catalog: 'openai', hindsight, ...options });
}

function server(name, prefix, url, hindsight, options = {}) {
  const base = prefix + '_BASE_URL';
  return compatible(name, prefix + '_API_KEY', url, hindsight, {
    base, required: url ? [] : [base], optionalKey: true, access: url ? 'Local server and optional API key' : 'Server and optional API key', ...options,
  });
}

// Ollama's source selectors have protocol meaning even on a local server.
// https://github.com/ollama/ollama/blob/e26e8ad74e547a85e3c723c7410cee2ffe87cedf/internal/modelref/modelref.go#L98-L118
export function ollamaCloud(model) {
  return /:\s*(?:cloud|[^/:]*-cloud)\s*$/i.test(model);
}

// Only known server protocols expose the allocation used for compaction.
// Ollama can also forward a cloud model through its local endpoint.
export function hasServingContext({ provider, model } = {}) {
  return providers[provider]?.servingContext && !(provider === 'ollama' && ollamaCloud(model));
}

function signIn(name, hindsight, instructions) {
  return { name, hindsight, access: 'Existing sign-in', instructions };
}

const routes = {
  openai: { name: 'OpenAI', client: 'eve/models/openai', helper: 'openai', key: 'OPENAI_API_KEY',
    base: 'OPENAI_BASE_URL', url: directBases.openai, catalog: 'openai', snapshot: 'openai', hindsight: 'openai' },
  anthropic: { name: 'Anthropic', aliases: ['Claude'], client: 'eve/models/anthropic', helper: 'anthropic', quickJsonTool: true, key: 'ANTHROPIC_API_KEY',
    base: 'ANTHROPIC_BASE_URL', url: directBases.anthropic, catalog: 'anthropic', snapshot: 'anthropic', hindsight: 'anthropic' },
  gateway: { name: 'Vercel AI Gateway', client: 'gateway', key: 'AI_GATEWAY_API_KEY', url: 'https://ai-gateway.vercel.sh/v1',
    catalog: 'gateway', publicList: true, snapshot: 'vercel', hindsight: 'openai', memoryURL: 'https://ai-gateway.vercel.sh/v1' },
  chatgpt: { name: 'ChatGPT', aliases: ['OpenAI', 'subscription'], access: 'Sign in', client: 'eve/models/openai', helper: 'chatgpt', catalog: 'chatgpt', hindsight: 'chatgpt' },
  google: { name: 'Google Gemini', client: '@ai-sdk/google', factory: 'createGoogle', key: 'GOOGLE_GENERATIVE_AI_API_KEY',
    url: 'https://generativelanguage.googleapis.com/v1beta', catalog: 'google', snapshot: 'google', memory: 'gemini', hindsight: 'gemini' },
  openrouter: { name: 'OpenRouter', client: '@openrouter/ai-sdk-provider', method: 'chat', factory: 'createOpenRouter', key: 'OPENROUTER_API_KEY',
    url: 'https://openrouter.ai/api/v1', catalog: 'openrouter', publicList: true, snapshot: 'openrouter', hindsight: 'openrouter' },
  groq: sdk('Groq', 'groq', 'createGroq', 'GROQ_API_KEY', 'https://api.groq.com/openai/v1',
    { catalog: 'openai', snapshot: 'groq', hindsight: 'groq' }),
  deepseek: sdk('DeepSeek', 'deepseek', 'createDeepSeek', 'DEEPSEEK_API_KEY', 'https://api.deepseek.com',
    { catalog: 'openai', snapshot: 'deepseek', hindsight: 'deepseek' }),
  fireworks: sdk('Fireworks AI', 'fireworks', 'createFireworks', 'FIREWORKS_API_KEY', 'https://api.fireworks.ai/inference/v1',
    { catalog: 'fireworks', snapshot: 'fireworks-ai', hindsight: 'fireworks' }),
  minimax: sdk('MiniMax', 'minimax', 'createMiniMax', 'MINIMAX_API_KEY', 'https://api.minimax.io/anthropic/v1',
    { quickJsonTool: true, snapshot: 'minimax', hindsight: 'minimax', memoryURL: 'https://api.minimax.io/v1' }),
  // The installed Hindsight default for legacy "zai" uses the Coding Plan.
  // Use a separate saved identity so an existing grant cannot move.
  zai: sdk('Z.AI', 'zai', 'createZai', 'ZAI_API_KEY', 'https://api.z.ai/api/paas/v4',
    { aliases: ['GLM'], snapshot: 'zai', memory: 'zai-api', hindsight: 'zai', memoryURL: 'https://api.z.ai/api/paas/v4' }),
  xai: sdk('xAI Grok', 'xai', 'createXai', 'XAI_API_KEY', 'https://api.x.ai/v1',
    { aliases: ['x.ai', 'x-ai'], catalog: 'openai', snapshot: 'xai', hindsight: 'openai', memoryURL: 'https://api.x.ai/v1' }),
  meta: sdk('Meta', 'meta', 'createMeta', 'META_API_KEY', 'https://api.meta.ai/v1',
    { aliases: ['Muse'], catalog: 'openai', snapshot: 'meta', hindsight: 'meta' }),
  mistral: sdk('Mistral AI', 'mistral', 'createMistral', 'MISTRAL_API_KEY', 'https://api.mistral.ai/v1',
    { catalog: 'openai', snapshot: 'mistral', ...lite('mistral') }),
  togetherai: sdk('Together AI', 'togetherai', 'createTogetherAI', 'TOGETHER_API_KEY', 'https://api.together.xyz/v1',
    { auth: 'key', catalog: 'togetherai', snapshot: 'togetherai', memoryURL: 'https://api.together.ai/v1', ...lite('together_ai') }),
  cohere: sdk('Cohere', 'cohere', 'createCohere', 'COHERE_API_KEY', 'https://api.cohere.com/v2',
    { catalog: 'cohere', snapshot: 'cohere', memoryURL: 'https://api.cohere.com/v2/chat', ...lite('cohere_chat') }),
  perplexity: sdk('Perplexity', 'perplexity', 'createPerplexity', 'PERPLEXITY_API_KEY', 'https://api.perplexity.ai',
    { catalog: 'perplexity' }),
  quiverai: sdk('QuiverAI', 'quiverai', 'createQuiverAI', 'QUIVERAI_API_KEY', 'https://api.quiver.ai/v1',
    { aliases: ['Arrow'], base: 'QUIVERAI_BASE_URL', catalog: 'quiverai', supportsStructuredOutputs: false }),
  deepinfra: sdk('DeepInfra', 'deepinfra', 'createDeepInfra', 'DEEPINFRA_API_KEY', 'https://api.deepinfra.com/v1',
    { catalog: 'deepinfra', snapshot: 'deepinfra', memoryURL: 'https://api.deepinfra.com/v1/openai', ...lite('deepinfra') }),
  alibaba: sdk('Alibaba Cloud Model Studio', 'alibaba', 'createAlibaba', 'ALIBABA_API_KEY',
    'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
    { aliases: ['Qwen', 'DashScope'], base: 'ALIBABA_BASE_URL', catalog: 'openai', snapshot: 'alibaba', ...lite('dashscope') }),
  baseten: sdk('Baseten', 'baseten', 'createBaseten', 'BASETEN_API_KEY', 'https://inference.baseten.co/v1',
    { catalog: 'openai', snapshot: 'baseten', ...lite('baseten') }),
  cerebras: sdk('Cerebras', 'cerebras', 'createCerebras', 'CEREBRAS_API_KEY', 'https://api.cerebras.ai/v1',
    { catalog: 'openai', snapshot: 'cerebras', ...lite('cerebras') }),
  huggingface: sdk('Hugging Face', 'huggingface', 'createHuggingFace', 'HUGGINGFACE_API_KEY', 'https://router.huggingface.co/v1',
    { access: 'Access token', catalog: 'openai', snapshot: 'huggingface', memoryURL: 'https://router.huggingface.co/v1', ...lite('huggingface') }),
  moonshotai: sdk('Moonshot AI', 'moonshotai', 'createMoonshotAI', 'MOONSHOT_API_KEY', 'https://api.moonshot.ai/v1',
    { aliases: ['Kimi'], catalog: 'openai', snapshot: 'moonshotai', ...lite('moonshot') }),
  tencent: sdk('Tencent Cloud TokenHub', 'tencent', 'createTencent', 'TENCENT_TOKENHUB_API_KEY', 'https://tokenhub-intl.tencentcloudmaas.com/v1',
    { catalog: 'openai', ...lite('tencent') }),
  gmicloud: sdk('GMI Cloud', 'gmicloud', 'createGmicloud', 'GMI_CLOUD_APIKEY', 'https://api.gmi-serving.com/v1',
    { catalog: 'openai', snapshot: 'gmicloud', hindsight: 'openai', memoryURL: 'https://api.gmi-serving.com/v1' }),
  subquadratic: sdk('SubQ', 'subquadratic', 'createSubquadratic', 'SUBQUADRATIC_API_KEY', 'https://api.subq.ai/v1',
    { aliases: ['Subquadratic'], catalog: 'openai', snapshot: 'subq', hindsight: 'openai', memoryURL: 'https://api.subq.ai/v1' }),
  ...aws('bedrock', 'Amazon Bedrock', 'amazon-bedrock', 'createAmazonBedrock', { quickJsonTool: true, hindsight: 'bedrock' }),
  ...aws('bedrock-anthropic', 'Amazon Bedrock Claude', 'amazon-bedrock/anthropic', 'createAmazonBedrockAnthropic', { publisher: 'anthropic', quickJsonTool: true }),
  ...aws('bedrock-mantle', 'Amazon Bedrock Mantle', 'amazon-bedrock/mantle', 'createBedrockMantle'),
  ...aws('bedrock-mantle-responses', 'Amazon Bedrock Mantle Responses', 'amazon-bedrock/mantle', 'createBedrockMantle', { method: 'responses' }),
  ...aws('anthropic-aws', 'Claude Platform on AWS', 'anthropic-aws', 'createAnthropicAws', { quickJsonTool: true }),
  vertexai: vertex('Google Vertex AI', '', 'createGoogleVertex', { publisher: 'google', hindsight: 'vertexai' }),
  'vertexai-anthropic': vertex('Google Vertex AI Claude', '/anthropic', 'createGoogleVertexAnthropic', { publisher: 'anthropic', quickJsonTool: true }),
  'vertexai-maas': vertex('Google Vertex AI MaaS', '/maas', 'createGoogleVertexMaas', { catalog: 'manual' }),
  'vertexai-xai': vertex('Google Vertex AI xAI', '/xai', 'createGoogleVertexXai', { catalog: 'manual' }),
  'vertexai-key': sdk('Google Vertex AI', 'google-vertex', 'createGoogleVertex', 'GOOGLE_VERTEX_API_KEY',
    'https://aiplatform.googleapis.com/v1/publishers/google', { access: 'Express API key', auth: 'express' }),
  azure: sdk('Azure OpenAI', 'azure', 'createAzure', 'AZURE_API_KEY', undefined,
    { cloud: 'azure', access: 'Deployment API key', required: ['AZURE_RESOURCE_NAME'], hindsight: 'openai' }),
  'azure-entra': sdk('Azure OpenAI', 'azure', 'createAzure', undefined, undefined, {
    cloud: 'azure', access: 'Microsoft Entra via Azure CLI', auth: 'entra', required: ['AZURE_RESOURCE_NAME'],
    fields: ['AZURE_TENANT_ID', 'AZURE_SUBSCRIPTION_ID', 'AZURE_RESOURCE_GROUP', 'AZURE_CONFIG_DIR'], catalog: 'azure',
  }),
  ollama: server('Ollama', 'OLLAMA', 'http://localhost:11434/v1', 'ollama', { catalog: 'ollama', servingContext: true, supportsStructuredOutputs: true, start: 'Start Ollama or run ollama serve, then retry.' }),
  lmstudio: server('LM Studio', 'LMSTUDIO', 'http://localhost:1234/v1', 'lmstudio', { servingContext: true, supportsStructuredOutputs: true, start: 'Start the local server in LM Studio, then retry.' }),
  'llama-server': server('llama.cpp server', 'LLAMA_SERVER', 'http://localhost:8080/v1', 'lmstudio', { servingContext: true, supportsStructuredOutputs: true, start: 'Start llama-server with your model, then retry.' }),
  custom: server('Custom server (OpenAI-compatible)', 'JOBBER_CUSTOM', undefined, 'lmstudio', { aliases: ['local', 'proxy', 'Chat Completions'] }),
  'open-responses': sdk('Open Responses server', 'open-responses', 'createOpenResponses', 'OPEN_RESPONSES_API_KEY',
    undefined, { base: 'OPEN_RESPONSES_URL', required: ['OPEN_RESPONSES_URL'], optionalKey: true,
      access: 'Endpoint URL and optional API key', auth: 'open-responses' }),
  'ollama-cloud': compatible('Ollama Cloud', 'OLLAMA_CLOUD_API_KEY', 'https://ollama.com/v1', 'ollama-cloud', { snapshot: 'ollama-cloud' }),
  atlas: compatible('Atlas Cloud', 'ATLAS_API_KEY', 'https://api.atlascloud.ai/v1', 'atlas'),
  requesty: compatible('Requesty', 'REQUESTY_API_KEY', 'https://router.requesty.ai/v1', 'requesty', { snapshot: 'requesty', publicList: true, supportsStructuredOutputs: true }),
  'requesty-eu': compatible('Requesty EU', 'REQUESTY_EU_API_KEY', 'https://router.eu.requesty.ai/v1', 'requesty',
    { memoryURL: 'https://router.eu.requesty.ai/v1', publicList: true, supportsStructuredOutputs: true }),
  volcano: compatible('Volcano Engine', 'VOLCANO_API_KEY', undefined, 'volcano',
    { aliases: ['ByteDance', 'Doubao', 'Ark'], base: 'VOLCANO_BASE_URL', required: ['VOLCANO_BASE_URL'], catalog: 'manual' }),

  // The server owns these clients, permissions and defaults. In particular
  // a subscription grant is never interchangeable with the service's API key.
  // The chat SDK uses Agent. Orchestrator has a different catalog
  // and a Chat Completions endpoint. See docs/managed-memory.md.
  'perplexity-orchestrator': { name: 'Perplexity Orchestrator', key: 'PERPLEXITY_API_KEY', hindsight: 'openai',
    catalog: 'openai', url: 'https://api.perplexity.ai/orchestrator/v1', memoryURL: 'https://api.perplexity.ai/orchestrator/v1',
    instructions: 'Uses Perplexity API credits. Choose an Orchestrator model with its creator prefix.' },
  'openai-responses': { name: 'OpenAI Responses', hindsight: 'openai-responses', key: 'OPENAI_API_KEY',
    base: 'OPENAI_BASE_URL', url: directBases.openai, catalog: 'openai', snapshot: 'openai' },
  llamacpp: { name: 'llama.cpp (built into Hindsight)', access: 'Local model file', hindsight: 'llamacpp',
    memoryFields: ['HINDSIGHT_API_LLAMACPP_MODEL_PATH'], instructions: 'Hindsight runs a local GGUF model for memory generation only.' },
  litellm: { name: 'LiteLLM', access: 'Backend credentials', hindsight: 'litellm',
    key: 'JOBBER_LITELLM_API_KEY', generationOnly: true, optionalKey: true,
    instructions: 'Use backend/model and check the backend credentials. Set JOBBER_LITELLM_API_KEY privately for a keyed service.' },
  litellmrouter: { name: 'LiteLLM Router', access: 'Router configuration', hindsight: 'litellmrouter' },
  'opencode-go': { name: 'OpenCode Go', access: 'Plan API key', hindsight: 'opencode-go',
    key: 'JOBBER_OPENCODE_GO_API_KEY', generationOnly: true, url: 'https://opencode.ai/zen/go/v1',
    instructions: 'Check that your plan includes the selected model at the installed OpenCode Go endpoint.' },
  'openai-codex': signIn('OpenAI Codex', 'openai-codex',
    'Use codex login under this OS account. Point HINDSIGHT_API_LLM_CODEX_HOME at the directory containing auth.json if needed.'),
  'claude-code': signIn('Claude Code', 'claude-code', 'Run claude auth login. Check your subscription terms before use.'),
  'claude-code-token': { name: 'Claude Code', access: 'Setup token', hindsight: 'claude-code',
    key: 'JOBBER_CLAUDE_CODE_SETUP_TOKEN', generationOnly: true, instructions: 'Use claude setup-token. Check your subscription terms before use.' },
  cursor: signIn('Cursor', 'cursor', 'Install cursor-agent and run cursor-agent login.'),
  'cursor-key': { name: 'Cursor', access: 'API key', hindsight: 'cursor', key: 'JOBBER_CURSOR_API_KEY', generationOnly: true,
    instructions: 'Install cursor-agent and use a Cursor API key.' },
  antigravity: signIn('Google Antigravity', 'antigravity', 'Run agy and sign in under this OS account. Check your local hooks.'),
  'github-copilot': signIn('GitHub Copilot', 'github-copilot', 'Open the Copilot CLI and sign in under this OS account.'),
  'github-copilot-token': { name: 'GitHub Copilot', access: 'GitHub token', hindsight: 'github-copilot',
    key: 'COPILOT_GITHUB_TOKEN', nativeAuth: true, instructions: 'Use a GitHub token with Copilot access.' },
  'anthropic-federation': { name: 'Anthropic', access: 'Workload identity federation', hindsight: 'anthropic',
    nativeAuth: true, required: ['ANTHROPIC_FEDERATION_RULE_ID', 'ANTHROPIC_ORGANIZATION_ID'],
    fields: ['ANTHROPIC_SERVICE_ACCOUNT_ID', 'ANTHROPIC_WORKSPACE_ID', 'ANTHROPIC_IDENTITY_TOKEN_FILE', 'ANTHROPIC_IDENTITY_TOKEN'],
    instructions: 'Configure your Anthropic federation rule, organization and workload identity. Use a renewable identity token file when possible.' },
  nous: signIn('Nous', 'nous', 'Run hermes portal under this OS account to sign in to Nous.'),
  'xai-oauth': signIn('SuperGrok', 'xai-oauth',
    'Use the managed Python interpreter with -m hindsight_api.engine.providers.xai_oauth_auth login. Check HINDSIGHT_API_XAI_OAUTH_TOKEN_PATH.'),

};

// The setup editor saves these as paths. The removal preview must
// protect the same references even if they belong only to memory.
export function connectionPath(name) {
  return name === vertexAccount || /(?:^|_)CLOUDSDK_CONFIG$|_(?:FILE|DIRECTORY|DIR|CREDENTIALS|PATH)$/i.test(name);
}

// Hindsight has its own Vertex selectors. Keep any further references
// private to memory so changing chat cannot retarget an existing service.
export function memoryField(name) {
  if (name === 'GOOGLE_VERTEX_PROJECT') return 'HINDSIGHT_API_LLM_VERTEXAI_PROJECT_ID';
  if (name === 'GOOGLE_VERTEX_LOCATION') return 'HINDSIGHT_API_LLM_VERTEXAI_REGION';
  return 'JOBBER_MEMORY_' + name;
}
export const vertexAccount = 'HINDSIGHT_API_LLM_VERTEXAI_SERVICE_ACCOUNT_KEY';

export const connections = Object.fromEntries(Object.entries(routes).map(([id, route]) => {
  const { required = [], fields = [], base, hindsight } = route;
  const inputs = [...new Set([...fields, ...required, ...(base ? [base] : [])])];
  const memoryFields = route.cloud && hindsight ? [...inputs, ...(route.key ? [route.key] : [])].map(memoryField) : route.memoryFields ?? [];
  if (route.cloud === 'google' && hindsight) memoryFields.push(vertexAccount);
  return [id, {
    id, aliases: [], access: 'API key', catalog: 'manual', required,
    ...(hindsight ? { memory: id } : {}), ...route,
    fields: inputs, memoryFields,
  }];
}));
export const providers = Object.fromEntries(Object.entries(connections).filter(([, route]) => route.client));
export const providerNames = Object.keys(providers);
export const providerKeys = Object.fromEntries(Object.values(providers)
  .filter(route => route.key).map(route => [route.id, route.key]));
export const memoryProviders = Object.fromEntries(Object.values(connections)
  .filter(route => route.memory).map(route => [route.memory, route]));

export function connectionURL(id, input = privateInput) {
  const { base, url } = connections[id];
  return (base && input(base)?.trim()) || url;
}

// Hindsight can have its own server, even when both roles use the
// same protocol. Keep discovery bound to the generation destination.
export function serverURL(route, credential) {
  return credential === 'HINDSIGHT_API_LLM_API_KEY'
    ? privateInput('HINDSIGHT_API_LLM_BASE_URL')?.trim() || route.url
    : connectionURL(route.id);
}

// In-process catalog identity only. Keep secrets out of the key. Invalidate
// matching credential slots on edits, even if the destination stayed put.
export function connectionIdentity(id, input = privateInput) {
  const route = connections[id];
  // Native sign-ins have no inventory here. Their inputs may include
  // bearer tokens, which must never become part of a catalog key.
  if (route.nativeAuth) return JSON.stringify([id]);
  return JSON.stringify([id, connectionURL(id, input), ...route.fields.filter(field => field !== route.base).map(input)]);
}

// A key and a profile can use the same destination settings. Keep those
// settings with the private account even when its method needs no key.
export const cloudFields = {};
for (const { cloud, fields, key } of Object.values(providers)) if (cloud) {
  const names = cloudFields[cloud] ??= new Set();
  for (const field of fields) names.add(field);
  if (key) names.add(key);
}
// Never let a subsequent shell or Eve project add a second credential
// source to a reviewed profile, including during a nested role exchange.
export const cloudOverrides = {
  aws: ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_SESSION_TOKEN', 'AWS_ROLE_ARN',
    'AWS_WEB_IDENTITY_TOKEN_FILE', 'AWS_ROLE_SESSION_NAME', 'AWS_DEFAULT_PROFILE',
    'AWS_ENDPOINT_URL_BEDROCK', 'AWS_ENDPOINT_URL_STS', 'AWS_ENDPOINT_URL_SSO', 'AWS_ENDPOINT_URL_SSO_OIDC'],
  google: ['google_application_credentials'],
};

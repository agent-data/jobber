import { isHindsightCloudUrl } from '@vectorize-io/hindsight-eve';
import { command } from './setup-commands.mjs';
import { spawnSync } from 'node:child_process';
import { hash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { memoryProviders, providers } from '../models/connections.mjs';
import { privateInput, publicBase } from '../models/direct-endpoints.mjs';
import { platformEnvironment } from './service-environment.mjs';

export const memoryLoginCommand = command('setup', '--memory-login');
export const memoryPlan = 'Hindsight uses a separate ChatGPT sign-in and plan permission for background memory generation. ' +
  'After preparation, run ' + memoryLoginCommand + ' in your private terminal.';

// The managed server binds this address. External Hindsight keeps its
// operator's URL. Node removes default ports: https://nodejs.org/api/url.html#urlport
export function supportsManagedAddress(endpoint) {
  return Boolean(endpoint && endpoint.port !== '0' && endpoint.origin === `http://127.0.0.1:${endpoint.port}` && endpoint.pathname === '/');
}

export function managedPort(endpoint) {
  if (!supportsManagedAddress(endpoint)) {
    const override = process.env.HINDSIGHT_API_URL ? 'Correct or unset HINDSIGHT_API_URL first. ' : '';
    throw new Error('Managed Hindsight serves http://127.0.0.1:PORT. Choose a fixed port from 1 to 65535 other than 80. ' + override +
      'Review with --memory managed --memory-url http://127.0.0.1:8888 or use --memory external for an existing service.');
  }
  return Number(endpoint.port);
}

const dedicated = 'HINDSIGHT_API_LLM_API_KEY';

// The configuration probe, approval screen and server must agree on each
// operation's endpoint. Refresh and vision reset only on an explicit provider.
// Indexed members own independent endpoints. See docs/managed-memory.md.
function generationSlots(provider, env, visit) {
  function slot(prefix, parent, resetOnProvider = false) {
    const target = prefix + 'PROVIDER';
    const base = prefix + 'BASE_URL';
    const key = prefix + 'API_KEY';
    const connection = (env[target] || parent?.connection || provider).toLowerCase();
    const reset = resetOnProvider && env[target];
    const endpoint = env[base] ? base : reset ? undefined : parent?.endpoint;
    const endpointOwner = env[base] ? connection : reset ? undefined : parent?.endpointOwner;
    const item = { prefix, target, base, key, connection, endpoint, endpointOwner };
    visit(item);
    return item;
  }
  const global = slot('HINDSIGHT_API_LLM_');
  const retain = slot('HINDSIGHT_API_RETAIN_LLM_', global);
  const reflect = slot('HINDSIGHT_API_REFLECT_LLM_', global);
  slot('HINDSIGHT_API_CONSOLIDATION_LLM_', global);
  slot('HINDSIGHT_API_MENTAL_MODEL_REFRESH_LLM_', reflect, true);
  slot('HINDSIGHT_API_VLM_', retain, true);
  for (const name of Object.keys(env)) {
    const member = /^(HINDSIGHT_API_(?:(?:RETAIN|REFLECT|CONSOLIDATION|MENTAL_MODEL_REFRESH)_)?LLM_\d+_)PROVIDER$/.exec(name);
    if (member && env[name]) slot(member[1]);
  }
}

// A process override wins per variable. Never assemble a new target with
// a previous file credential, including on the first managed setup.
export function generationRoute(provider, processKeys, hindsight = {}) {
  const route = new Set();
  const endpoints = new Set();
  const shellInputs = new Set();
  generationSlots(provider, process.env, ({ prefix, target, base, key, connection, endpoint }) => {
    if (endpoint && privateInput(endpoint) && !publicBase(connection, privateInput(endpoint)))
      endpoints.add(endpoint);
    // Private entry writes only to .env. Use the same inheritance decision
    // to identify keys that would then conflict with a shell override.
    if ([target, base, endpoint, key].some(name => processKeys.has(name))) {
      shellInputs.add(key);
      shellInputs.add(base);
    }
    if (processKeys.has(target)) {
      for (const name of [base, key, prefix + 'MODEL']) {
        if (process.env[name] && !processKeys.has(name))
          throw new Error(`${target} would inherit ${name} from the private .env. Remove it or override them together.`);
      }
    }
    if (prefix !== 'HINDSIGHT_API_LLM_' && process.env[target]) route.add(target);
    for (const name of new Set([base, endpoint])) {
      if (!name || privateInput(name) === undefined) continue;
      route.add(name);
      if (process.env[key] && processKeys.has(name) !== processKeys.has(key)) {
        throw new Error(`Set ${name} and ${key} together in the same private environment or remove the stale assignment.`);
      }
    }
  });
  // A retrieval address can redirect a dedicated key too. Side overrides
  // inherit the main address only when absent. See docs/managed-memory.md.
  function retrieval(prefix, inherited) {
    const base = prefix + 'BASE_URL';
    const key = prefix + 'API_KEY';
    const endpoint = process.env[base] === undefined ? inherited : base;
    if (!endpoint || !process.env[endpoint]) return;
    route.add(endpoint);
    endpoints.add(endpoint);
    if (process.env[key] && processKeys.has(endpoint) !== processKeys.has(key))
      throw new Error(`Set ${endpoint} and ${key} together in the same private environment or remove the stale assignment.`);
    return endpoint;
  }
  const embedding = 'HINDSIGHT_API_EMBEDDINGS_OPENAI_';
  const sides = ['QUERY', 'PASSAGE'];
  if (hindsight.knowledgeEmbeddingsProvider?.toLowerCase() === 'text') sides.push('KB_TEXT');
  if (hindsight.embeddingsProvider?.toLowerCase() === 'openai') retrieval(embedding);
  for (const side of sides) {
    const prefix = 'HINDSIGHT_API_' + side + '_EMBEDDINGS_';
    if ((process.env[prefix + 'PROVIDER'] ?? hindsight.embeddingsProvider)?.toLowerCase() === 'openai')
      retrieval(prefix + 'OPENAI_', embedding + 'BASE_URL');
  }
  if (hindsight.rerankerProvider?.toLowerCase() === 'openrouter') retrieval('HINDSIGHT_API_RERANKER_OPENROUTER_');
  // Compare managed routes across builds without persisting private URLs or keys.
  const digest = route.size ? hash('sha256', JSON.stringify([...route].sort().map(name => [name, privateInput(name)]))) : undefined;
  return { digest, endpoints: [...endpoints], shellInputs };
}

// Jobber stores a billing route. Only the Hindsight child needs the
// compatible client name and endpoint for Vercel. No key crosses routes.
const gatewayBase = providers.gateway.memoryURL;
export function memoryProvider(chat) {
  return providers[chat]?.memory ?? chat;
}

export function memoryConnection(provider, input = privateInput) {
  const target = memoryProviders[provider];
  const route = target?.id ?? provider;
  const base = input('HINDSIGHT_API_LLM_BASE_URL');
  if (provider === 'gateway') {
    if (base && base.replace(/\/$/, '') !== gatewayBase || input(dedicated) !== undefined)
      throw new Error('Check HINDSIGHT_API_LLM_BASE_URL and HINDSIGHT_API_LLM_API_KEY before sharing Gateway. Keep a dedicated compatible connection with --memory-provider openai or clear its overrides.');
    return { route, credential: target.key };
  }
  // A raw Hindsight name does not authorize the chat credential. In
  // particular, legacy zai has no approved pairing with the standard API.
  if (!target?.client || target.hindsight !== provider || provider === 'chatgpt')
    return { route, custom: !target?.client };
  const custom = !publicBase(route, base);
  const chatOnly = target.base && !publicBase(route, input(target.base));
  const own = custom || chatOnly || input(dedicated) !== undefined;
  return { route, custom, credential: own ? dedicated : target.key };
}

export function generationEnvironment({ provider, model, reasoning, embeddingsProvider, rerankerProvider, knowledgeEmbeddingsProvider }) {
  const { credential } = memoryConnection(provider);
  const memory = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
    /^(HINDSIGHT_API_|HF_|TRANSFORMERS_|TOKENIZERS_|TORCH_|OMP_|MKL_|UV_CACHE_DIR$)/.test(name)));
  // API client credentials are scoped separately to the approved service.
  delete memory.HINDSIGHT_API_KEY;
  delete memory.HINDSIGHT_API_URL;
  // These settings determine Hindsight's *effective* key fallbacks. Inspect
  // the same values that the server will start with. See docs/managed-memory.md.
  if (embeddingsProvider) memory.HINDSIGHT_API_EMBEDDINGS_PROVIDER = embeddingsProvider;
  if (rerankerProvider) memory.HINDSIGHT_API_RERANKER_PROVIDER = rerankerProvider;
  if (knowledgeEmbeddingsProvider) memory.HINDSIGHT_API_KB_EMBEDDINGS_PROVIDER = knowledgeEmbeddingsProvider;
  if (provider === 'gateway') memory.HINDSIGHT_API_LLM_BASE_URL = gatewayBase;
  memory.HINDSIGHT_API_LLM_PROVIDER = provider === 'gateway' ? 'openai' : provider;
  generationSlots(provider, memory, ({ base, key, connection, endpoint, endpointOwner }) => {
    // Hindsight 1.3.1 has no default for Volcano. Its OpenAI-compatible
    // client would otherwise send the Ark credential to the OpenAI API.
    if (connection === 'volcano' && (endpointOwner !== connection || !memory[endpoint]?.trim()))
      throw new Error('Set ' + base + ' to the Volcano Engine Ark address for this credential.');
    if (connection === 'gemini' && memory[base])
      throw new Error(`Hindsight Gemini uses the Google API directly and ignores ${base}. Remove that override or choose another memory provider and matching key.`);
    if (provider === 'gateway' && connection === 'openai' && base !== endpoint &&
        endpoint === 'HINDSIGHT_API_LLM_BASE_URL' && memory[key])
      throw new Error(`Set ${base} alongside ${key}. Otherwise Hindsight would send this independent key to Gateway.`);
    // AsyncAnthropic appends /v1/messages. Keep custom proxy paths intact.
    if (connection === 'anthropic' && memory[base]?.replace(/\/$/, '') === 'https://api.anthropic.com/v1')
      memory[base] = 'https://api.anthropic.com';
  });
  return { ...platformEnvironment(), ...memory, PYTHON_DOTENV_DISABLED: '1', HINDSIGHT_API_SKIP_LLM_VERIFICATION: 'true',
    HINDSIGHT_API_LLM_MODEL: model, HINDSIGHT_API_LLM_REASONING_EFFORT: reasoning,
    [dedicated]: process.env[credential ?? dedicated] };
}

function authentication(info, key) {
  if (info.provider.toLowerCase() === 'chatgpt') return '';
  if (!info.needsKey) return 'Check the memory provider’s own authentication settings.';
  if (key && process.env[key]?.trim()) return `Credential present in ${key}.`;
  if (key === dedicated) return `Set ${dedicated} privately or remove its empty assignment.`;
  return `Before starting, set ${dedicated}${key ? ' or ' + key : ''} privately.`;
}

// Use the same installation as managed start. Never surface raw Python errors,
// which can contain private configuration. See ../docs/managed-memory.md.
export function readManagedGeneration(hindsight) {
  const { provider } = hindsight;
  const result = spawnSync(hindsight.python, ['-I', '-B', fileURLToPath(new URL('./hindsight-config.py', import.meta.url))], {
    encoding: 'utf8', env: generationEnvironment(hindsight),
  });
  const failure = new Error(`Cannot read managed Hindsight configuration with ${hindsight.python}. Check the installed Hindsight API, JOBBER_HINDSIGHT_PYTHON and provider settings or select JOBBER_HINDSIGHT_MODE=external.`);
  if (result.error || result.status !== 0 || result.signal) throw failure;
  let info;
  try { info = JSON.parse(result.stdout); } catch { throw failure; }
  if (info?.provider !== (provider === 'gateway' ? 'openai' : provider) || typeof info.model !== 'string' || !info.model.trim()) throw failure;
  if (!info.hasDefault && !info.explicitOnly) throw new Error(`No supported Hindsight selection for ${provider}. Set HINDSIGHT_API_LLM_PROVIDER to a supported memory provider and supply its credentials or use JOBBER_HINDSIGHT_MODE=external.`);
  return { ...info, ...memoryConnection(provider), provider };
}

export function checkManagedLaunch(hindsight) {
  if (!hindsight.provider || !hindsight.model) throw new Error(`Run ${command('setup')} to resolve managed Hindsight generation, then rebuild and restart.`);
  const info = readManagedGeneration(hindsight);
  if (info.missing.length) throw new Error('Configure matching memory settings before starting: ' + info.missing.join(', '));
  if (info.needsKey && !info.hasKey) throw new Error(authentication(info, info.credential));
  return info.chatgpt;
}

// Readiness probes only test database connectivity. Avoid the billable LLM
// health probe and private admin output here. See docs/managed-memory.md.
export function memoryReadiness(saved, launched) {
  const mode = launched?.mode ?? process.env.JOBBER_HINDSIGHT_MODE ?? saved?.hindsight?.mode ?? 'managed';
  const provider = launched ? launched.configuration?.provider : process.env.HINDSIGHT_API_LLM_PROVIDER ?? saved?.hindsight?.provider;
  const knownPlan = launched?.chatgpt || provider?.toLowerCase() === 'chatgpt';
  const next = mode === 'external' ? 'Check generation access with the external Hindsight operator.'
    : launched?.chatgpt === false ? 'Check generation access with the configured memory provider.'
    : (knownPlan ? 'Check Hindsight sign-in and plan permission' : 'If memory uses ChatGPT, check sign-in and plan permission') +
      ' privately with ' + memoryLoginCommand + '. Restart Jobber after repair.';
  return { source: launched ? 'launch' : 'settings', mode, authorization: 'unverified', generation: 'unverified', next };
}

export function memorySetup(hindsight, main) {
  // Use the same Cloud check as the adapter that constructs memory at startup.
  // See ../docs/managed-memory.md#choosing-a-connection.
  if (hindsight.mode === 'external') return {
    message: 'External Hindsight. Its operator controls memory generation.',
    credential: isHindsightCloudUrl(hindsight.url) ? 'HINDSIGHT_API_KEY' : undefined,
  };
  const provider = hindsight.provider ?? memoryProvider(main.provider);
  const info = readManagedGeneration({ ...hindsight, provider });
  const mapDefault = provider === 'gateway' && !hindsight.model;
  // Some supported Hindsight routes inherit a generic model string even
  // though the provider has no default. Require the owner's actual ID.
  const requiresModel = !hindsight.model && !info.hasDefault && info.explicitOnly;
  const message = [
    requiresModel ? 'Choose an exact memory model with --memory-model for ' + provider + '.' :
    mapDefault ? 'Resolve the installed default ' + info.model + ' in the public Gateway catalog or choose --memory-model with a complete Gateway ID.' :
      `Managed Hindsight ${info.version} generation: ${provider} / ${info.model}${info.effort ? ' (' + info.effort + ')' : ''}.`,
    mapDefault || requiresModel ? '' : hindsight.model ? 'Confirm this configured choice before starting.' : 'Selected the installed provider default.',
    authentication(info, info.credential),
    ...info.overrides,
    info.chatgpt ? memoryPlan : '',
    info.chatgpt && !info.chatgptRequired ? 'Configured alternatives can receive memory content and charge separately.' : '',
    info.missing.length ? 'Before starting, configure matching ' + info.missing.join(', ') + '.' : '',
    'Access and inference are unverified.',
  ].filter(Boolean).join(' ');
  return { provider, route: info.route, custom: info.custom, maxCompletion: info.maxCompletion,
    ...(requiresModel ? { requiresModel } : mapDefault ? { defaultModel: info.model } : { model: info.model }), message, chatgpt: info.chatgpt, chatgptRequired: info.chatgptRequired,
    credential: info.needsKey ? info.credential ?? dedicated : undefined, missing: info.missing };
}

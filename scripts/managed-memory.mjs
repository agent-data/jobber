import { isHindsightCloudUrl } from '@vectorize-io/hindsight-eve';
import { command } from './setup-commands.mjs';
import { spawnSync } from 'node:child_process';
import { hash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { connectionURL, memoryProviders, providers, memoryField, vertexAccount } from '../models/connections.mjs';
import { knownModelLimit } from '../models/discovery.mjs';
import { privateInput, publicBase } from '../models/direct-endpoints.mjs';
import { builtInModel } from './llamacpp.mjs';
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

// LiteLLM accepts model IDs that contain a full inference endpoint.
export const memoryModelLabel = model => model?.includes('://') ? 'private model URL' : model;

const dedicated = 'HINDSIGHT_API_LLM_API_KEY';

// The configuration probe, approval screen and server must agree on each
// operation's endpoint. Refresh and vision reset only on an explicit provider.
// Indexed members own independent endpoints. See docs/managed-memory.md.
function generationSlots(provider, env, visit) {
  function slot(prefix, parent, resetOnProvider = false) {
    const target = prefix + 'PROVIDER';
    const base = prefix + 'BASE_URL';
    const key = prefix + 'API_KEY';
    const connection = (env[target] || parent?.connection || provider || '').toLowerCase();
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

// Before installation only unindexed providers are unambiguous. Indexed
// declarations need Hindsight's effective strategy and member list.
export function builtInSelection(provider, env = process.env) {
  let direct = false;
  let indexed = false;
  generationSlots(provider, env, ({ prefix, connection }) => {
    if (connection !== 'llamacpp') return;
    if (/_[0-9]+_$/.test(prefix)) indexed = true;
    else direct = true;
  });
  return { direct, indexed };
}

// A process override wins per variable. Never assemble a new target with
// a previous file credential, including on the first managed setup.
export function generationRoute(provider, processKeys, hindsight = {}) {
  const route = new Set();
  const endpoints = new Set();
  const shellInputs = new Set();
  // The managed child maps the selected runtime override to api_base.
  // Include its actual source in approval even when chat uses another API.
  const runtime = bedrockEndpoint(memoryProviders[provider], privateInput);
  if (runtime) {
    route.add(runtime);
    endpoints.add(runtime);
  }
  generationSlots(provider, process.env, ({ prefix, target, base, key, connection, endpoint }) => {
    const modelName = prefix + 'MODEL';
    const model = modelName === 'HINDSIGHT_API_LLM_MODEL' ? hindsight.model ?? privateInput(modelName) : privateInput(modelName);
    if (model?.includes('://')) {
      route.add(modelName);
      endpoints.add(modelName);
    }
    if (connection === 'xai-oauth' && privateInput('HINDSIGHT_API_XAI_OAUTH_BASE_URL')) {
      route.add('HINDSIGHT_API_XAI_OAUTH_BASE_URL');
      endpoints.add('HINDSIGHT_API_XAI_OAUTH_BASE_URL');
    }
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
  const digest = route.size ? hash('sha256', JSON.stringify([...route].sort().map(name =>
    [name, name === 'HINDSIGHT_API_LLM_MODEL' ? hindsight.model ?? privateInput(name) : privateInput(name)]))) : undefined;
  return { digest, endpoints: [...endpoints], shellInputs };
}

export function separateCloud(target, input = privateInput) {
  return target?.cloud && target.memoryFields.some(field => input(field)?.trim());
}

function bedrockEndpoint(target, input, scoped = separateCloud(target, input)) {
  if (target?.cloud !== 'aws' || input(dedicated) !== undefined) return;
  for (const name of ['AWS_ENDPOINT_URL_BEDROCK_RUNTIME', 'AWS_ENDPOINT_URL']) {
    const field = scoped ? memoryField(name) : name;
    if (input(field)) return field;
  }
}

// A Jobber connection identifies the account. Only the managed child uses
// the underlying protocol. Keep a native provider without a pairing (e.g.
// a saved "zai", whose default is the coding endpoint) on its own settings.
export function memoryProvider(chat) {
  return providers[chat]?.memory;
}

export const tokenVariant = { cursor: 'cursor-key', 'claude-code': 'claude-code-token' };

export function memoryConnection(provider, input = privateInput) {
  // Existing Hindsight CLI clients give a configured token precedence
  // over login. Preserve the saved ID and show the actual access method.
  const token = input(dedicated);
  const keyed = token?.trim() && tokenVariant[provider?.toLowerCase()];
  const target = memoryProviders[keyed || provider];
  const route = target?.id ?? provider;
  const client = target?.hindsight ?? provider;
  const base = input('HINDSIGHT_API_LLM_BASE_URL');
  const separate = token !== undefined;
  if (!target) return { route, client, custom: true, credential: dedicated };
  if (target.nativeAuth && (base || separate))
    throw new Error('Remove HINDSIGHT_API_LLM_BASE_URL and HINDSIGHT_API_LLM_API_KEY or choose a separate memory connection for ' + target.name + '.');
  if (provider === 'gateway' && (separate || base && base.replace(/\/$/, '') !== target.memoryURL))
    throw new Error('Check HINDSIGHT_API_LLM_BASE_URL and HINDSIGHT_API_LLM_API_KEY before sharing Gateway. Keep a dedicated compatible connection with --memory-provider openai or clear its overrides.');
  // Preserve explicit native server pairs. An independently configured
  // Hindsight address must not redirect a provider's shared key or listing.
  const scoped = separateCloud(target, input);
  const selected = name => input(scoped ? memoryField(name) : name);
  const server = target.auth === 'compatible' && target.base;
  const named = target.memoryURL ?? (target.prefix || server ? connectionURL(route, input) : undefined);
  let endpoint = server && (base || separate) || provider === 'minimax' && separate && base ? undefined : named;
  const runtime = bedrockEndpoint(target, input, scoped);
  if (runtime) endpoint = input(runtime);
  if (provider === 'azure') {
    const resource = selected('AZURE_RESOURCE_NAME');
    if (resource && !createRequire(import.meta.url)('@ai-sdk/provider-utils').isValidHostnamePart(resource))
      throw new Error('AZURE_RESOURCE_NAME must be one resource name without a domain or path.');
    if (resource) endpoint = 'https://' + resource + '.openai.azure.com/openai/v1';
  }
  if (endpoint && base && base.replace(/\/$/, '') !== endpoint.replace(/\/$/, ''))
    throw new Error('Check HINDSIGHT_API_LLM_BASE_URL for ' + target.name + '. Use a separate provider and key for a different destination.');
  // A separate key suppresses the shared endpoint. In particular the
  // lmstudio client would otherwise send a llama.cpp key to port 1234.
  if ((endpoint || server) && separate && !base && (target.prefix || client !== provider))
    throw new Error('Pair HINDSIGHT_API_LLM_API_KEY with HINDSIGHT_API_LLM_BASE_URL for ' + target.name + ' or use its own provider key.');
  const custom = Boolean(base && !endpoint && base.replace(/\/$/, '') !== target.url && !publicBase(route, base));
  const chatOnly = provider === 'openai-responses' ? !publicBase('openai', input('OPENAI_BASE_URL')) :
    !endpoint && target.base && !publicBase(route, input(target.base));
  const credential = separate || custom || chatOnly || (target.optionalKey && base) ? dedicated :
    scoped && target.key ? memoryField(target.key) : target.key;
  // Hindsight's documented compatible clients differ for a keyed and
  // a keyless server. Both require the selected custom address.
  const keyedServer = provider === 'custom' && input(credential)?.trim();
  return { route, client: keyedServer ? 'openai' : client, custom: custom || scoped || Boolean(target.cloud && (separate || base || endpoint)),
    credential, endpoint, prefix: target.prefix };
}

export function generationEnvironment(hindsight, resolved) {
  const env = childEnvironment(hindsight, memoryConnection(hindsight.provider));
  let active = resolved?.llamacpp;
  if (active === undefined) {
    const { direct, indexed } = builtInSelection(hindsight.provider, env);
    active = direct || indexed && hindsight.python && readManagedGeneration(hindsight).llamacpp;
  }
  if (active) env.HINDSIGHT_API_LLAMACPP_GPU_LAYERS ??= '0';
  else {
    delete env.HINDSIGHT_API_LLAMACPP_MODEL_PATH;
    delete env.HINDSIGHT_API_LLAMACPP_GPU_LAYERS;
  }
  return env;
}

function childEnvironment({ provider, model, reasoning, embeddingsProvider, rerankerProvider, knowledgeEmbeddingsProvider },
  { credential, endpoint, client, prefix }) {
  const target = memoryProviders[provider];
  // The owner selects a service ID. LiteLLM alone needs the backend
  // namespace. An absent ID must still resolve the installed native default.
  if (prefix && model && !model.startsWith(prefix)) model = prefix + model;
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
  if (target?.nativeAuth) {
    for (const field of target.fields) if (process.env[field]) memory[field] = process.env[field];
    if (target.key) memory[target.key] = privateInput(target.key);
  }
  // Keep the runtime address out of STS and role resolution. LiteLLM
  // accepts a direct api_base and sends an explicit key as bearer auth.
  if (target?.cloud) {
    const scoped = separateCloud(target);
    const read = name => privateInput(scoped ? memoryField(name) : name);
    if (target.cloud === 'aws') {
      memory.AWS_REGION = memory.AWS_DEFAULT_REGION = read('AWS_REGION');
      if (target.auth === 'profile' && !credential) {
        for (const field of target.fields) if (!field.includes('URL') && read(field)) memory[field] = read(field);
        memory.AWS_PROFILE_NAME = memory.AWS_PROFILE;
        memory.AWS_IGNORE_CONFIGURED_ENDPOINT_URLS = 'true';
      }
    }
    if (target.cloud === 'google') {
      for (const field of target.fields) {
        const value = read(field);
        if (!value) continue;
        if (target.required.includes(field)) memory[memoryField(field)] = value;
        else if (!memory[vertexAccount]) memory[field] = value;
      }
    }
  }
  if (provider === 'azure' && !endpoint)
    throw new Error('Set AZURE_RESOURCE_NAME alongside AZURE_API_KEY for the selected Azure deployment.');
  if (target?.base && target.required.includes(target.base) && !endpoint && !memory.HINDSIGHT_API_LLM_BASE_URL)
    throw new Error('Set ' + target.base + ' with the matching credential' +
      (client === 'volcano' ? ' for Ark, or supply an independent HINDSIGHT_API_LLM_BASE_URL and key.' : '.'));
  if (endpoint) memory.HINDSIGHT_API_LLM_BASE_URL = endpoint;
  memory.HINDSIGHT_API_LLM_PROVIDER = client;
  generationSlots(provider, memory, ({ base, key, connection, endpoint: inherited, endpointOwner }) => {
    // LiteLLM can substitute both host and credential from the Hub's
    // download environment. Preserve the local cache and token-file path.
    if (connection === 'litellm') {
      delete memory.HF_API_BASE;
      delete memory.HF_TOKEN;
    }
    // Hindsight 1.3.1 has no default for Volcano. Its OpenAI-compatible
    // client would otherwise send the Ark credential to the OpenAI API.
    if (connection === 'volcano' && (endpointOwner !== connection || !memory[inherited]?.trim()))
      throw new Error('Set ' + base + ' to the Volcano Engine Ark address for this credential.');
    if (connection === 'gemini' && memory[base])
      throw new Error(`Hindsight Gemini uses the Google API directly and ignores ${base}. Remove that override or choose another memory provider and matching key.`);
    if (endpoint && base !== inherited && inherited === 'HINDSIGHT_API_LLM_BASE_URL' && memory[key])
      throw new Error(`Set ${base} alongside ${key}. Otherwise Hindsight would send this independent key to ${memoryProviders[provider].name}.`);
    // AsyncAnthropic appends /v1/messages. Keep custom proxy paths intact.
    if (connection === 'anthropic' && memory[base]?.replace(/\/$/, '') === 'https://api.anthropic.com/v1')
      memory[base] = 'https://api.anthropic.com';
  });
  return { ...platformEnvironment(), ...memory, PYTHON_DOTENV_DISABLED: '1', HINDSIGHT_API_SKIP_LLM_VERIFICATION: 'true',
    HINDSIGHT_API_LLM_MODEL: model, HINDSIGHT_API_LLM_REASONING_EFFORT: reasoning,
    [dedicated]: !target?.nativeAuth && credential ? privateInput(credential) : undefined };
}

function authentication(info, key) {
  if (info.provider.toLowerCase() === 'chatgpt') return '';
  if (!info.needsKey) return memoryProviders[info.provider]?.instructions ?? 'Check the memory provider’s own authentication settings.';
  if (key && process.env[key]?.trim()) return `Credential present in ${key}.`;
  if (memoryProviders[info.provider]?.nativeAuth || memoryProviders[info.provider]?.generationOnly) return `Before starting, set ${key} privately.`;
  if (key === dedicated) return `Set ${dedicated} privately or remove its empty assignment.`;
  return `Before starting, set ${dedicated}${key ? ' or ' + key : ''} privately.`;
}

// Use the same installation as managed start. Never surface raw Python errors,
// which can contain private configuration. See ../docs/managed-memory.md.
export function readManagedGeneration(hindsight, previous) {
  const { provider } = hindsight;
  const connection = memoryConnection(provider);
  const env = childEnvironment(hindsight, connection);
  if (provider.toLowerCase() === 'litellm' && previous?.provider?.toLowerCase() === 'litellm' && previous.model && hindsight.model &&
      previous.model !== hindsight.model && env[dedicated]) env.JOBBER_PREVIOUS_LITELLM_MODEL = previous.model;
  const result = spawnSync(hindsight.python, ['-I', '-B', fileURLToPath(new URL('./hindsight-config.py', import.meta.url))], {
    encoding: 'utf8', env,
  });
  const failure = new Error(`Cannot read managed Hindsight configuration with ${hindsight.python}. Check the installed Hindsight API, JOBBER_HINDSIGHT_PYTHON and provider settings or select JOBBER_HINDSIGHT_MODE=external.`);
  if (result.error || result.status !== 0 || result.signal) throw failure;
  let info;
  try { info = JSON.parse(result.stdout); } catch { throw failure; }
  if (info?.backendChange) throw new Error('Changing the LiteLLM backend could send your saved key elsewhere. Remove ' + connection.credential + ' before changing backends, then set the new credential privately.');
  if (info?.invalidRouter) throw new Error('Set ' + info.invalidRouter + ' privately to valid Router JSON with a default group.');
  if (info?.provider !== connection.client || typeof info.model !== 'string' || !info.model.trim()) throw failure;
  if (!info.hasDefault && !info.explicitOnly) throw new Error(`No supported Hindsight selection for ${provider}. Set HINDSIGHT_API_LLM_PROVIDER to a supported memory provider and supply its credentials or use JOBBER_HINDSIGHT_MODE=external.`);
  const target = memoryProviders[connection.route] ?? memoryProviders[provider];
  if (target?.cloud) {
    const scoped = separateCloud(target);
    for (const field of target.required) {
      if (field === 'AWS_PROFILE' && connection.credential) continue;
      // Hindsight defaults an independently configured Vertex project
      // to us-central1. A newly shared selection needs an explicit location.
      if (field === 'GOOGLE_VERTEX_LOCATION' && scoped) continue;
      const source = scoped ? memoryField(field) : field;
      if (!privateInput(source)?.trim()) info.missing.push(source);
    }
  }
  if (target?.nativeAuth) {
    for (const field of target.required) if (!privateInput(field)?.trim()) info.missing.push(field);
    if (target.key) info.hasKey = Boolean(privateInput(target.key)?.trim());
    if (provider === 'anthropic-federation' && !privateInput('ANTHROPIC_IDENTITY_TOKEN_FILE') && !privateInput('ANTHROPIC_IDENTITY_TOKEN'))
      info.missing.push('ANTHROPIC_IDENTITY_TOKEN_FILE');
  }
  return { ...info, ...connection, provider, model: connection.client.toLowerCase() === 'litellmrouter' ? 'default' : hindsight.model ?? info.model,
    needsKey: target?.nativeAuth ? Boolean(target.key) : info.needsKey || Boolean(connection.credential && target?.cloud || target?.key && !target.optionalKey) };
}

export function checkManagedLaunch(hindsight) {
  if (!hindsight.provider || !hindsight.model) throw new Error(`Run ${command('setup')} to resolve managed Hindsight generation, then rebuild and restart.`);
  const info = readManagedGeneration(hindsight);
  if (info.llamacpp) {
    const { issue } = builtInModel();
    if (issue) throw new Error(issue + ' Run ' + command('setup') + ' to review built-in memory.');
  }
  if (info.missingLlamaCpp) throw new Error('Built-in Hindsight needs the local-llm extra, including llama-cpp-python[server]. Run ' + command('setup') + ' to prepare it or choose another memory provider.');
  if (info.missing.length) throw new Error('Configure matching memory settings before starting: ' + info.missing.join(', '));
  if (info.needsKey && !info.hasKey) throw new Error(authentication(info, info.credential));
  return { chatgpt: info.chatgpt, llamacpp: info.llamacpp };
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

export function memorySetup(hindsight, main, previous) {
  // Use the same Cloud check as the adapter that constructs memory at startup.
  // See ../docs/managed-memory.md#choosing-a-connection.
  if (hindsight.mode === 'external') return {
    message: 'External Hindsight. Its operator controls memory generation.',
    credential: isHindsightCloudUrl(hindsight.url) ? 'HINDSIGHT_API_KEY' : undefined,
  };
  const provider = hindsight.provider ?? memoryProvider(main.provider);
  if (!provider) return { missing: ['memory-provider'],
    message: 'Choose a separate managed connection with --memory-provider or use --memory external.' };
  const info = readManagedGeneration({ ...hindsight, provider }, previous);
  const client = info.client.toLowerCase();
  const mapDefault = !hindsight.model && (info.prefix || ['openai', 'lmstudio'].includes(client) && provider.toLowerCase() !== client);
  // Some supported Hindsight routes inherit a generic model string even
  // though the provider has no default. Require the owner's actual ID.
  const router = client === 'litellmrouter';
  const requiresModel = !hindsight.model && !router && (provider === 'azure' || provider === 'custom' || client === 'litellm' && !info.prefix || !info.hasDefault && info.explicitOnly ||
    info.custom && Boolean(privateInput('HINDSIGHT_API_LLM_BASE_URL')) && ['openai', 'openai-responses', 'lmstudio', 'minimax'].includes(client));
  // Only an implicit ID on its own service can be disqualified by
  // published capabilities. An explicit model remains the owner's choice.
  const defaultLimit = !hindsight.model && !mapDefault && !router && !requiresModel
    ? knownModelLimit(info.route, info.model, 'memory', info) : undefined;
  const message = [
    client === 'llamacpp' ? 'The GGUF file determines which model runs. ' + memoryModelLabel(info.model) + ' is a server alias.' :
    router ? 'LiteLLM Router uses the default model group. Configure model_list with model_name "default" and its deployment credentials privately.' :
    requiresModel ? 'Choose an exact memory model with --memory-model for ' + provider + '.' :
    defaultLimit ? 'Hindsight default ' + memoryModelLabel(info.model) + ' · ' + defaultLimit + '. Choose a memory model with --memory-model.' :
    mapDefault && provider !== 'gateway' ? 'Check the installed default on ' + memoryProviders[provider].name + ' or choose --memory-model on this connection.' :
    mapDefault ? 'Resolve the installed default ' + info.model + ' in the public Gateway catalog or choose --memory-model with a complete Gateway ID.' :
      `Managed Hindsight ${info.version} generation: ${provider} / ${memoryModelLabel(info.model)}${info.effort ? ' (' + info.effort + ')' : ''}.`,
    client === 'llamacpp' || router || mapDefault || requiresModel || defaultLimit ? '' : hindsight.model ? 'Confirm this configured choice before starting.' : 'Selected the installed provider default.',
    info.needsKey ? (memoryProviders[info.route] ?? memoryProviders[provider])?.instructions : '',
    authentication(info, info.credential),
    ...info.overrides,
    info.chatgpt ? memoryPlan : '',
    info.chatgpt && !info.chatgptRequired ? 'Configured alternatives can receive memory content and charge separately.' : '',
    info.missing.length ? 'Before starting, configure matching ' + info.missing.join(', ') + '.' : '',
    'Access and inference are unverified.',
  ].filter(Boolean).join(' ');
  return { provider, route: info.route, client, llamacpp: info.llamacpp, custom: info.custom, maxCompletion: info.maxCompletion,
    missingLlamaCpp: info.missingLlamaCpp, structuredOutputInPrompt: info.structuredOutputInPrompt,
    ...(requiresModel ? { requiresModel } : mapDefault || defaultLimit ? { defaultModel: info.model, defaultLimit } : { model: info.model }),
    message, chatgpt: info.chatgpt, chatgptRequired: info.chatgptRequired,
    credential: info.needsKey ? info.credential ?? dedicated : memoryProviders[provider]?.optionalKey ? info.credential : undefined,
    optionalKey: Boolean(memoryProviders[provider]?.optionalKey), missing: info.missing };
}

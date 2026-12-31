import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { isDeepStrictEqual, parseEnv } from 'node:util';
import { checkPrivate, replacePrivate, withSave } from '../models/private-files.mjs';
import { home } from './runtime-record.mjs';
import { join, resolve } from 'node:path';
import { configureOpenAI, directBases, openAIEnvironment, privateInput, publicBase } from '../models/direct-endpoints.mjs';
import { generationRoute, managedPort, memoryConnection, memoryProvider, memorySetup, tokenVariant } from './managed-memory.mjs';
import { connectionChanges, selectedConnections } from './connections.mjs';
import { notificationSettings } from '../notifications/destination.mjs';
import { providers, memoryProviders, cloudFields, cloudOverrides } from '../models/connections.mjs';
import { modelDefaults, modelsFromSettings, validateModelSettings } from '../models/settings.mjs';

export { home };
export const configPath = join(home, 'config.json');
export const envPath = join(home, '.env');
// Child operations must resolve the committed file again, with each
// original shell value still distinguishable from a private assignment.
export const launchShell = { ...process.env };
const processKeys = new Set(Object.keys(launchShell));
export const fromShell = key => processKeys.has(key);
// A wizard draft replaces the effective source as well as the value.
// Discard restores both. Keep launchShell intact for child processes.
export function inputSource(name, shell) {
  if (shell) processKeys.add(name);
  else processKeys.delete(name);
}
// Resolve each selected account with its own endpoint before creating any
// adapters. A saved standard key has an implicit standard URL. A later shell
// must not redirect it. See docs/storage.md#private-input and node:util.parseEnv.
export const connectionFields = { AGENT_DATA_API_KEY: ['AGENT_DATA_BASE_URL'] };
// One credential can feed several native protocols. Retain every field
// that could redirect any of them, including the AWS-wide fallback.
const serverBases = {};
for (const { key, fields, optionalKey, base } of Object.values(providers)) {
  if (optionalKey && base) serverBases[key] = base;
  if (key) connectionFields[key] = [...new Set([...(connectionFields[key] ?? []), ...fields])];
}
// Hindsight receives an API key only for its approved full service URL.
// Native file overrides keep their meaning. A wizard binding is private
// credential metadata, never an override of the owner's editable address.
export const memoryBinding = {};
export function memoryKey(url) {
  return memoryBinding.address === url ? process.env.HINDSIGHT_API_KEY ?? '' : '';
}
export function savedGenerationKey(provider, env) {
  const { credential = 'HINDSIGHT_API_LLM_API_KEY' } = memoryConnection(provider, name => env[name]);
  const target = memoryProviders[provider];
  const server = target?.optionalKey && target.base && (env.HINDSIGHT_API_LLM_BASE_URL || env[target.base]);
  return env[credential]?.trim() || server ? credential : undefined;
}

export const environmentSource = existsSync(envPath) ? readFileSync(envPath, 'utf8') : '';
export const savedEnvironment = parseEnv(environmentSource);
if (environmentSource || fromShell('HINDSIGHT_API_LLM_PROVIDER')) {
  const saved = savedEnvironment;
  function pin(names) {
    for (const name of names) {
      processKeys.delete(name);
      delete process.env[name];
    }
  }
  // Keep a saved GGUF choice through restart. Even an empty value is a
  // deliberate request for Hindsight’s default rather than another file.
  if (Object.hasOwn(saved, 'HINDSIGHT_API_LLAMACPP_MODEL_PATH'))
    processKeys.delete('HINDSIGHT_API_LLAMACPP_MODEL_PATH');
  if (saved.HINDSIGHT_API_KEY?.trim()) {
    processKeys.delete('HINDSIGHT_API_KEY');
    processKeys.delete('HINDSIGHT_API_URL');
    delete process.env.HINDSIGHT_API_URL;
    memoryBinding.address = saved.JOBBER_HINDSIGHT_KEY_URL ?? saved.HINDSIGHT_API_URL ??
      readSettingsFile().hindsight?.url ?? defaults().hindsight.url;
  }
  for (const [key, fields] of Object.entries(connectionFields)) {
    // Keep keyless servers keyless on restart. For older files with
    // only a base, an entire shell pair can still select another server.
    if (!saved[key]?.trim()) {
      const base = serverBases[key];
      if (!base || !saved[base] || (saved[key] !== '' && fromShell(base))) continue;
      delete process.env[key];
    }
    processKeys.delete(key);
    for (const base of fields) {
      processKeys.delete(base);
      delete process.env[base];
    }
  }
  for (const [cloud, fields] of Object.entries(cloudFields)) {
    if (![...fields].some(name => saved[name]?.trim())) continue;
    pin(fields);
    pin(cloudOverrides[cloud] ?? []);
  }
  // Keep memory-only grants with the private account that selected them.
  // Native clients can use these without HINDSIGHT_API_LLM_API_KEY.
  const grants = [
    ['HINDSIGHT_API_LLM_CHATGPT_HOME'], ['HINDSIGHT_API_LLM_CODEX_HOME'], ['HINDSIGHT_API_LLM_CLAUDE_CODE_SETTINGS'],
    ['HINDSIGHT_API_XAI_OAUTH_TOKEN_PATH', 'HINDSIGHT_API_XAI_OAUTH_BASE_URL',
      'HINDSIGHT_API_XAI_OAUTH_CLIENT_ID', 'HINDSIGHT_API_XAI_OAUTH_SCOPE'],
  ];
  for (const target of Object.values(memoryProviders)) {
    if (target.nativeAuth || target.generationOnly)
      grants.push(target.key ? [target.key, ...target.fields] : target.fields);
    if (target.cloud) {
      if (target.required.every(name => saved[name]?.trim())) pin(target.memoryFields);
      else grants.push(target.memoryFields);
    }
  }
  for (const fields of grants) if (fields.some(name => saved[name]?.trim())) pin(fields);
  // Only a conflicting shell requires looking up the saved generator
  // here. Pin the whole selected connection before Hindsight can substitute
  // its generic key or redirect the shared account. Leave independent
  // operation overrides and environment-only installations untouched.
  const generation = ['PROVIDER', 'MODEL', 'REASONING_EFFORT', 'API_KEY', 'BASE_URL']
    .map(field => 'HINDSIGHT_API_LLM_' + field);
  if (generation.some(fromShell)) {
    const provider = saved.HINDSIGHT_API_LLM_PROVIDER ?? readSettingsFile().hindsight?.provider;
    // A lone shell address and a dedicated file key are a split pair.
    // Let generationRoute explain that conflict on managed paths only.
    const split = saved.HINDSIGHT_API_LLM_API_KEY && fromShell('HINDSIGHT_API_LLM_BASE_URL') &&
      !fromShell('HINDSIGHT_API_LLM_API_KEY');
    const cloud = memoryProviders[provider];
    const savedCloud = cloud?.cloud && [...cloud.required, ...cloud.memoryFields].some(name => saved[name]?.trim());
    if (!split && (savedCloud || provider === 'chatgpt' || savedGenerationKey(provider, saved))) pin(generation);
  }
  for (const [name, value] of Object.entries(saved)) if (!fromShell(name)) process.env[name] = value;
}
delete process.env.JOBBER_HINDSIGHT_KEY_URL;
if (fromShell('HINDSIGHT_API_KEY')) memoryBinding.address = process.env.HINDSIGHT_API_URL ??
  readSettingsFile().hindsight?.url ?? defaults().hindsight.url;
// The SDK reads the lowercase ADC alias as well. Record the same source
// for Hindsight and for a later login, where the shell may be absent.
if (!process.env.GOOGLE_APPLICATION_CREDENTIALS && process.env.google_application_credentials) {
  process.env.GOOGLE_APPLICATION_CREDENTIALS = process.env.google_application_credentials;
  inputSource('GOOGLE_APPLICATION_CREDENTIALS', fromShell('google_application_credentials'));
}
// A role profile may start an inner web-identity exchange before the
// Bedrock request. Keep that exchange on its native AWS destination.
if (process.env.AWS_PROFILE || process.env.AWS_ENDPOINT_URL || cloudOverrides.aws.some(name => process.env[name]))
  process.env.AWS_IGNORE_CONFIGURED_ENDPOINT_URLS = 'true';
configureOpenAI();
// Native Eve 1.27 and Linq clients use default fetch. Keep authenticated
// supervisor calls and inherited child traffic to Jobber on the Mac.
// https://nodejs.org/api/http.html#built-in-proxy-support
const bypass = process.env.no_proxy ?? process.env.NO_PROXY ?? '';
const hosts = bypass.split(/[,\s]+/);
const local = hosts.includes('*') || hosts.includes('127.0.0.1') ? bypass : [bypass, '127.0.0.1'].filter(Boolean).join(',');
process.env.no_proxy = process.env.NO_PROXY = local;
process.env.JOBBER_QUICK_MODEL_SET = String(process.env.JOBBER_QUICK_MODEL !== undefined);

// Check the original pair, including a custom OpenAI pair isolated from
// Eve's account transport. A private prompt always writes to the file.
export function directKeyIssue(key) {
  const provider = Object.keys(directBases).find(name => key === name.toUpperCase() + '_API_KEY');
  const search = key === 'AGENT_DATA_API_KEY';
  if (search && !fromShell(key)) return;
  for (const field of connectionFields[key] ?? []) {
    const value = privateInput(field);
    if (!value || fromShell(key) === fromShell(field)) continue;
    if (provider && publicBase(provider, value)) continue;
    if (search && value.replace(/\/$/, '') === 'https://agent-data.motie.dev') continue;
    return `Set ${field} and ${key} together in the same private environment. Supply both in your shell or remove both shell overrides and use Jobber’s private .env. Then repeat your review.`;
  }
}

export function memoryInputIssue(name, shellInputs) {
  const dedicated = name === 'HINDSIGHT_API_LLM_API_KEY';
  if (!dedicated && !/^HINDSIGHT_API_(?:(?:RETAIN|REFLECT|CONSOLIDATION|MENTAL_MODEL_REFRESH)_LLM|VLM)_(?:API_KEY|BASE_URL)$/.test(name)) return;
  if (!shellInputs) {
    // Standalone private entry has no setup proposal. Consult saved routes only.
    const saved = readSettingsFile();
    const provider = process.env.HINDSIGHT_API_LLM_PROVIDER ?? saved.hindsight?.provider ?? saved.models?.main?.provider ?? '';
    shellInputs = generationRoute(provider, processKeys).shellInputs;
  }
  const shell = shellInputs.has(name);
  if (dedicated && !shell) return;
  const source = shell ? 'your shell' : 'Jobber’s private .env';
  return `Set ${name} in ${source}. Keep the matching provider, endpoint and key together in the same private environment or remove the override. Repeat the review with the same choices.`;
}

// Eve loads project files after Jobber has resolved the process and private
// environment. Protect the absence of a quick override and each direct key’s
// destination during start and dev. See docs/model-controls.md.
export function eveEnvironment(hindsight = settings().values.hindsight) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^(JOBBER_MEMORY_|JOBBER_LINQ_|JOBBER_(?:ACTIVE_)?TELEGRAM_|TELEGRAM_(?:BOT_TOKEN|WEBHOOK_SECRET_TOKEN)$|LINQ_|HINDSIGHT_API_(?!KEY$|URL$))/.test(key)));
  for (const target of Object.values(memoryProviders)) if (target.nativeAuth || target.generationOnly) {
    for (const field of target.fields) delete env[field];
    if (target.key) delete env[target.key];
  }
  // Eve protects even an empty inherited value from project files. The Find
  // client omits an empty base so SDK 0.3.0 supplies its own default.
  // https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/internal/development-environment.ts#L93-L117
  if (env.AGENT_DATA_API_KEY && directKeyIssue('AGENT_DATA_API_KEY')) throw new Error(directKeyIssue('AGENT_DATA_API_KEY'));
  env.AGENT_DATA_BASE_URL ??= '';
  env.HINDSIGHT_API_KEY = memoryKey(hindsight.url);
  env.HINDSIGHT_API_URL = hindsight.url;
  Object.assign(env, openAIEnvironment());
  for (const [provider, standard] of Object.entries(directBases)) {
    const key = provider.toUpperCase() + '_API_KEY';
    const base = provider.toUpperCase() + '_BASE_URL';
    if (!env[key]) continue;
    const issue = directKeyIssue(key);
    if (issue) throw new Error(issue);
    env[base] ??= standard;
  }
  // Preview the same private grant precedence during an edit, before
  // the next process can reread it. Do not revive a competing shell key.
  for (const [cloud, fields] of Object.entries(cloudFields)) {
    const bound = [...fields].some(name => env[name] && !fromShell(name));
    for (const name of fields) if (!env[name] || bound && fromShell(name)) env[name] = '';
    for (const name of cloudOverrides[cloud] ?? []) env[name] = '';
  }
  // Keep Eve project files from supplying a key or redirecting a local
  // server after Jobber has resolved an intentionally keyless connection.
  for (const [key, fields] of Object.entries(connectionFields)) {
    if (key === 'AGENT_DATA_API_KEY' || key === 'OPENAI_API_KEY' || key === 'ANTHROPIC_API_KEY') continue;
    const issue = env[key] && directKeyIssue(key);
    if (issue) throw new Error(issue);
    for (const field of fields) env[field] ??= '';
    env[key] ??= '';
  }
  // The JS SDK's inner STS, SSO and web identity clients may otherwise
  // reuse a general endpoint intended only for the Bedrock runtime.
  if (env.AWS_PROFILE) env.AWS_IGNORE_CONFIGURED_ENDPOINT_URLS = 'true';
  // Pin absent values too. Eve can reload project files after launch.
  const custom = !publicBase('openai', env.OPENAI_BASE_URL);
  env.JOBBER_OPENAI_BASE_URL = custom ? env.OPENAI_BASE_URL : '';
  env.JOBBER_OPENAI_API_KEY = custom ? env.OPENAI_API_KEY ?? '' : '';
  env.OPENAI_BASE_URL = directBases.openai;
  env.OPENAI_API_KEY = custom ? '' : env.OPENAI_API_KEY ?? '';
  return env;
}

export function defaults() {
  return {
    models: {
      ...modelDefaults(),
      importedFrom: null,
      quick: undefined,
    },
    workspace: join(home, 'workspace'),
    memory: { namespace: 'jobber-personal', scope: 'personal' },
    runtime: { port: 3000, workflowData: join(home, 'workflow') },
    // An unavailable host zone stays empty so setup can request a configured zone.
    // It must not silently become UTC; saved settings/environment can resolve it.
    scheduling: { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone ?? '' },
    notifications: { destination: null, destinations: [], legacyRef: null, recoveryCron: '*/5 * * * *' },
    linq: null,
    hindsight: {
      mode: 'managed', python: join(home, 'hindsight', 'venv', 'bin', 'python'),
      cache: join(home, 'cache', 'huggingface'), pg0Home: join(home, 'hindsight', 'pg0'),
      pg0Installation: join(home, 'hindsight', 'pg0', 'installation'),
      url: 'http://127.0.0.1:8888', provider: undefined, model: undefined, reasoning: undefined,
      embeddingsProvider: 'local', embeddingsModel: 'BAAI/bge-small-en-v1.5', embeddingsForceCpu: true,
      rerankerProvider: 'local', rerankerModel: 'hindsight-ai/hs-rerank-1', rerankerForceCpu: true,
      knowledgeEmbeddingsProvider: 'text',
    },
  };
}

// Only this application's settings are composed here. Provider behavior stays in native Eve/Hindsight.
const overrides = {
  workspace: 'JOBBER_WORKDIR', 'memory.namespace': 'JOBBER_MEMORY_NAMESPACE',
  'memory.scope': 'JOBBER_MEMORY_SCOPE', 'runtime.port': 'JOBBER_PORT', 'runtime.workflowData': 'WORKFLOW_LOCAL_DATA_DIR',
  'scheduling.timezone': 'JOBBER_TIMEZONE',
  'notifications.recoveryCron': 'JOBBER_NOTIFICATION_RECOVERY_CRON',
  'hindsight.mode': 'JOBBER_HINDSIGHT_MODE', 'hindsight.python': 'JOBBER_HINDSIGHT_PYTHON',
  'hindsight.cache': 'HF_HOME', 'hindsight.pg0Home': 'PG0_HOME', 'hindsight.pg0Installation': 'PG0_INSTALLATION_DIR',
  'hindsight.url': 'HINDSIGHT_API_URL', 'hindsight.provider': 'HINDSIGHT_API_LLM_PROVIDER', 'hindsight.model': 'HINDSIGHT_API_LLM_MODEL',
  'hindsight.reasoning': 'HINDSIGHT_API_LLM_REASONING_EFFORT', 'hindsight.embeddingsProvider': 'HINDSIGHT_API_EMBEDDINGS_PROVIDER',
  'hindsight.embeddingsModel': 'HINDSIGHT_API_EMBEDDINGS_LOCAL_MODEL', 'hindsight.embeddingsForceCpu': 'HINDSIGHT_API_EMBEDDINGS_LOCAL_FORCE_CPU',
  'hindsight.rerankerProvider': 'HINDSIGHT_API_RERANKER_PROVIDER', 'hindsight.rerankerModel': 'HINDSIGHT_API_RERANKER_LOCAL_MODEL',
  'hindsight.rerankerForceCpu': 'HINDSIGHT_API_RERANKER_LOCAL_FORCE_CPU', 'hindsight.knowledgeEmbeddingsProvider': 'HINDSIGHT_API_KB_EMBEDDINGS_PROVIDER',
};

function validateSettingPaths(saved, supported, parentPath) {
  for (const key of Object.keys(saved)) {
    const path = parentPath ? `${parentPath}.${key}` : key;
    if (!Object.hasOwn(supported, key)) {
      throw new Error(`${configPath}: ${path} is an unrecognized Jobber setting and cannot be applied. Correct the setting name. Supported fields in ${parentPath || 'the root object'}: ${Object.keys(supported).join(', ')}.`);
    }
    if (supported[key] !== null && typeof supported[key] === 'object' && saved[key] && typeof saved[key] === 'object' && !Array.isArray(saved[key])) {
      validateSettingPaths(saved[key], supported[key], path);
    }
  }
}

export function readSettingsFile() {
  let saved = {};
  if (existsSync(configPath)) {
    try { saved = JSON.parse(readFileSync(configPath, 'utf8')); }
    catch (error) { throw new Error(`Cannot read JSON settings at ${configPath}. Correct the file and retry.`, { cause: error }); }
  }
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) throw new Error(`${configPath} must contain a JSON object.`);
  return saved;
}

export function settings(saved = readSettingsFile()) {
  return resolveSettings(saved, false);
}

// A first review needs the actual path, environment overrides and service
// prerequisites before the owner chooses a model. Build and start stay strict.
export function previewSettings(candidate) {
  return resolveSettings(candidate, true);
}

// Use the same constraints when correcting masked input in the wizard.
export function hindsightAddressIssue(address) {
  if (!address || !['http:', 'https:'].includes(address.protocol) || address.username || address.password || address.search || address.hash)
    return 'Use an HTTP or HTTPS Hindsight API URL without credentials, query or fragment. Supply HINDSIGHT_API_KEY privately.';
}

function resolveSettings(saved, preview) {
  const values = defaults();
  validateSettingPaths(saved, { ...values, login: null, checklistPending: null, connections: null, setupChannel: null, models: { ...values.models, main: null, deep: null } }, '');
  if (saved.checklistPending !== undefined && saved.checklistPending !== true)
    throw new Error('Check the unanswered connection checklist in config.json.');
  if (saved.login !== undefined && typeof saved.login !== 'boolean') throw new Error('Check the login setting in config.json.');
  if (!preview || saved.models?.main) Object.assign(values.models, modelsFromSettings(saved), { importedFrom: saved.models?.importedFrom ?? null });
  const sources = {};
  for (const [path, envName] of Object.entries(overrides)) {
    const parts = path.split('.');
    let savedValue = saved;
    for (const part of parts) {
      if (savedValue === undefined) break;
      if (!savedValue || typeof savedValue !== 'object' || Array.isArray(savedValue)) throw new Error(`${configPath}: ${path} must be inside an object.`);
      savedValue = savedValue[part];
    }
    const target = parts.slice(0, -1).reduce((value, part) => value[part], values);
    const field = parts.at(-1);
    let value = savedValue ?? target[field];
    let source = savedValue === undefined ? 'default' : configPath;
    if (savedValue === null) throw new Error(`${configPath}: ${path} must not be null.`);
    if (process.env[envName] !== undefined) {
      value = process.env[envName];
      source = `${processKeys.has(envName) ? 'environment' : envPath}:${envName}`;
      if (typeof target[field] === 'number') value = Number(value);
      if (typeof target[field] === 'boolean') {
        if (!['true', 'false'].includes(value)) throw new Error(`${source}: ${path} must be true or false.`);
        value = value === 'true';
      }
    }
    // An unresolved host zone is a setup question. An explicit override
    // still has to be valid. https://nodejs.org/api/cli.html#tz
    if (preview && path === 'scheduling.timezone' && source === 'default' && !value) continue;
    // Optional generation settings have no bundled provider or model.
    if (target[field] === undefined && value === undefined) continue;
    const expected = target[field] === undefined ? 'string' : typeof target[field];
    if (typeof value !== expected || (typeof value === 'string' && value.trim() === '')) throw new Error(`${source}: ${path} must be a nonempty ${expected}.`);
    target[field] = value;
    sources[path] = source;
  }
  let address;
  try { address = new URL(values.hindsight.url); } catch (error) { throw new Error(`${sources['hindsight.url']}: hindsight.url must be a complete URL.`, { cause: error }); }
  try { if (values.scheduling.timezone) new Intl.DateTimeFormat('en', { timeZone: values.scheduling.timezone }); }
  catch (error) { throw new Error('Set scheduling.timezone in config.json or JOBBER_TIMEZONE to your IANA timezone before building Jobber.', { cause: error }); }
  if (!Number.isInteger(values.runtime.port) || values.runtime.port < 0 || values.runtime.port > 65535) throw new Error('runtime.port must be a TCP port (0–65535; 0 selects an available port).');
  if (!['managed', 'external'].includes(values.hindsight.mode)) throw new Error('hindsight.mode must be managed (Jobber starts it) or external (you manage it).');
  const { hindsight } = values;
  const addressIssue = hindsightAddressIssue(address);
  if (addressIssue && (preview || hindsight.mode === 'managed')) throw new Error(addressIssue);
  if (hindsight.mode === 'managed') {
    managedPort(address);
    hindsight.url = address.origin;
  }
  if (hindsight.mode === 'managed' && saved.hindsight?.model && !hindsight.provider) {
    throw new Error('Confirm hindsight.provider for the existing memory model in config.json or set HINDSIGHT_API_LLM_PROVIDER.');
  }
  const provider = hindsight.provider ?? memoryProvider(values.models.main?.provider);
  const generation = hindsight.mode === 'managed' && provider ? generationRoute(provider, processKeys, hindsight) : undefined;
  if (generation) hindsight.generationRoute = generation.digest;
  if (hindsight.mode === 'managed' && saved.hindsight?.provider && saved.hindsight.provider !== hindsight.provider) {
    if (saved.hindsight.model && !process.env.HINDSIGHT_API_LLM_MODEL) {
      throw new Error('Changing HINDSIGHT_API_LLM_PROVIDER cannot reuse a different provider’s saved model. Set HINDSIGHT_API_LLM_MODEL and matching credentials, or edit the saved provider and remove its old model and reasoning before rerunning setup.');
    }
    if (!process.env.HINDSIGHT_API_LLM_REASONING_EFFORT) {
      hindsight.reasoning = undefined;
      delete sources['hindsight.reasoning'];
    }
  }
  values.workspace = resolve(home, values.workspace);
  values.runtime.workflowData = resolve(home, values.runtime.workflowData);
  for (const field of ['python', 'cache', 'pg0Home', 'pg0Installation']) values.hindsight[field] = resolve(home, values.hindsight[field]);
  // Keep credential and private phone fingerprints out of config, build and Eve.
  values.connections = selectedConnections(saved).map(entry => {
    if (entry.assistant) {
      const { app, deferred } = entry.assistant;
      return { id: entry.id, channel: entry.channel, assistant: { app, deferred } };
    }
    if (!entry.linq) return entry;
    const { keyHash, phoneHash, ...linq } = entry.linq;
    return { ...entry, linq };
  });
  Object.assign(values.notifications, notificationSettings(saved.notifications));
  sources['notifications.destination'] = saved.notifications?.destination === undefined ? 'default' : configPath;
  values.linq = saved.linq ?? null;
  if (values.linq !== null) {
    if (typeof values.linq !== 'object' || Array.isArray(values.linq)) throw new Error(`${configPath}: linq must be null or an owner enrollment object.`);
    validateSettingPaths(values.linq, { ownerId: '', line: '' }, 'linq');
    if (values.linq.ownerId === 'unknown') throw new Error(`${configPath}: linq.ownerId must identify the enrolled sender. The native missing-sender value cannot grant access.`);
    for (const field of ['ownerId', 'line']) {
      if (typeof values.linq[field] !== 'string' || values.linq[field].trim() === '') throw new Error(`${configPath}: linq.${field} must be a nonempty string. Complete the approved phone enrollment or set linq to null.`);
    }
  }
  sources.linq = saved.linq === undefined ? 'default' : configPath;
  return { values, sources, generationEndpoints: generation?.endpoints ?? [], generationShellInputs: generation?.shellInputs };
}

// Merge deliberate edits into the current saved document. A change of
// memory provider cannot carry a previous provider's model or effort.
export function setupCandidate(saved, selection, edits = {}, proposedConnections) {
  const models = { ...modelDefaults(), ...saved.models };
  if (selection) models.main = selection;
  const editingConnections = edits.apply || edits.channel || edits.repair || edits.remove || edits['remove-destination'] ||
    edits['withdraw-updates'] || edits['restore-updates'];
  // Review already needs this projection for channel guidance. At save
  // time recompute it from the current file for the conflict checks.
  const proposed = proposedConnections ?? (editingConnections ? connectionChanges(saved, edits) : saved);
  const candidate = { ...proposed, models };
  // Legacy contributor saves need no checklist. Only guided memory setup
  // opens this question. Maintenance and credential writes leave it alone.
  if (edits.memoryOnly) candidate.checklistPending = true;
  else if (edits.checklistAnswered || edits.json && edits.channel?.length) delete candidate.checklistPending;
  if (edits.login !== undefined) candidate.login = edits.login === 'yes';
  if (edits.timezone) candidate.scheduling = { ...saved.scheduling, timezone: edits.timezone };
  if (edits.memory || edits['memory-url'] || edits['memory-provider'] || edits['memory-model']) {
    const h = { ...saved.hindsight };
    if (edits.memory === 'managed' && h.mode === 'external' && !edits['memory-url']) h.url = defaults().hindsight.url;
    if (edits.memory) h.mode = edits.memory;
    if (edits['memory-url']) h.url = edits['memory-url'];
    if (edits['memory-provider'] && h.provider !== edits['memory-provider']) {
      const existing = process.env.HINDSIGHT_API_LLM_API_KEY !== undefined;
      const keyed = tokenVariant[edits['memory-provider'].toLowerCase()];
      if (keyed && existing && process.env.HINDSIGHT_API_LLM_PROVIDER !== edits['memory-provider'])
        throw new Error('Remove HINDSIGHT_API_LLM_API_KEY before using sign-in, or select ' + keyed + ' for a dedicated credential.');
      if (h.provider && (existing || process.env.HINDSIGHT_API_LLM_BASE_URL))
        throw new Error('A dedicated memory credential or endpoint belongs to the previous provider. Update its private settings together before switching.');
      h.provider = edits['memory-provider'];
      delete h.model;
      delete h.reasoning;
    }
    if (edits['memory-model']) {
      h.provider ??= process.env.HINDSIGHT_API_LLM_PROVIDER ?? memoryProvider(models.main?.provider);
      h.model = edits['memory-model'];
    }
    candidate.hindsight = h;
  }
  return candidate;
}

export function defaultNotificationPreferences() {
  return readFileSync(new URL('../notifications/preferences-default.md', import.meta.url), 'utf8');
}

// Preserve untouched preferences, including blanks. A first publication
// must not overwrite an owner's concurrent creation. See docs/storage.md.
function preferenceEdit(workspace, draft) {
  const path = join(workspace, 'notification-preferences.md');
  return {
    check() {
      if (!draft) return;
      const current = existsSync(path) ? readFileSync(path, 'utf8') : undefined;
      if (current !== draft.original)
        throw new Error('Notification preferences changed during setup. Reopen setup to review them.');
    },
    publish() {
      if (!draft && existsSync(path)) return;
      try { replacePrivate(path, draft?.content ?? defaultNotificationPreferences(), { create: draft?.original === undefined }); }
      catch (error) { if (draft || error.code !== 'EEXIST') throw error; }
    },
  };
}

export function setup(selection, edits, resolvedMemory, completed, privateInputs, { names = [], beforeSave } = {}) {
  let message, workspace, address;
  function prepare(saved) {
    const candidate = setupCandidate(saved, selection, edits);
    const { values } = settings(candidate);
    workspace = values.workspace;
    address = values.hindsight.url;
    const memory = resolvedMemory ?? memorySetup(values.hindsight, candidate.models.main, saved.hindsight);
    if (!resolvedMemory && (memory.defaultLimit || memory.requiresModel || memory.missing?.includes('memory-provider'))) throw new Error(memory.message);
    if (!resolvedMemory && memory.defaultModel)
      throw new Error('Choose a qualified ' + memory.provider + ' model with guided setup, set HINDSIGHT_API_LLM_PROVIDER and its own model, or use external Hindsight.');
    message = memory.message;
    if (memory.provider && (!candidate.hindsight?.provider || candidate.hindsight.provider === memory.provider)) {
      candidate.hindsight = { ...candidate.hindsight, provider: memory.provider, model: candidate.hindsight?.model ?? memory.model };
    }
    return candidate;
  }
  const saved = readSettingsFile();
  const candidate = prepare(existsSync(configPath) ? saved : defaults());
  validateModelSettings(candidate);
  const preferences = preferenceEdit(workspace, edits?.notificationPreferences);
  function publish(changed) {
    completed?.push(...changed);
    // JSON omits undefined fields. Reuse exactly the published state for the
    // next setup step rather than rereading files that are still locked.
    const serialized = !isDeepStrictEqual(saved, candidate) ? JSON.stringify(candidate, null, 2) + '\n' : undefined;
    if (serialized) replacePrivate(configPath, serialized);
    completed?.push('settings');
    const seed = existsSync(envPath) ? undefined : '# Provider secrets only. Saved model and agent-data keys take precedence.\n# OPENAI_API_KEY=\n# ANTHROPIC_API_KEY=\n# AI_GATEWAY_API_KEY=\n# GOOGLE_GENERATIVE_AI_API_KEY=\n# OPENROUTER_API_KEY=\n# AGENT_DATA_API_KEY=\n# HINDSIGHT_API_LLM_API_KEY=\n# HINDSIGHT_API_KEY=\n';
    if (seed) replacePrivate(envPath, seed);
    // https://nodejs.org/api/fs.html#fsmkdirsyncpath-options
    try { mkdirSync(workspace, { recursive: true }); }
    catch (cause) {
      throw new Error(`Cannot create the workspace (${cause.code}). Check JOBBER_WORKDIR and directory permissions, then apply the saved choices.`, { cause });
    }
    preferences.publish();
    return { saved: serialized ? JSON.parse(serialized) : saved, seed };
  }
  if (privateInputs) privateInputs.save(names, {
    publish, validate: preferences.check, address, hindsight: candidate.hindsight, beforeSave,
  });
  else {
    mkdirSync(home, { recursive: true, mode: 0o700 });
    withSave(home, () => {
      if (!isDeepStrictEqual(readSettingsFile(), saved)) throw new Error('Settings changed. Repeat setup.');
      checkPrivate(configPath);
      preferences.check();
      publish([]);
    });
  }
  return message;
}

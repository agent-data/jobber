import catalog from './public-catalog.json' with { type: 'json' };
import { privateInput, publicBase } from './direct-endpoints.mjs';
import { providers } from './native.mjs';
import { chatGptRecovery } from './chatgpt.mjs';

// Only temporary unavailability permits an explicitly selected public backup.
// Never surface response bodies, request headers or error causes in an Eve tool.
export class ModelDiscoveryError extends Error {
  constructor(message, temporary = false) {
    super(message);
    this.temporary = temporary;
  }
}

// Whitelist only provider-documented codes. In particular, Anthropic advises
// against matching human-readable messages. See docs/model-controls.md.
function listingFailure(provider, status, error, retry) {
  const wait = /^\d{1,9}$/.test(retry) ? ' Retry after ' + Number(retry) + ' seconds.' : '';
  if (status === 429 && provider === 'openai') {
    switch (error?.code) {
      case 'credit_balance_exhausted': return 'Credit balance exhausted. Check the billing account.';
      case 'organization_spend_limit_exceeded': return 'Organization spend limit reached.';
      case 'project_spend_limit_exceeded': return 'Project spend limit reached.';
      case 'api_key_spend_limit_exceeded': return 'API key spend limit reached.';
      case 'organization_usage_limit_exceeded': return 'Organization usage limit reached.';
      case 'insufficient_quota': return 'Quota exhausted. Check the billing account and limits.';
    }
    if (error?.type === 'insufficient_quota') return 'Quota exhausted. Check the billing account and limits.';
    if (error?.type === 'rate_limit_error' || error?.code === 'rate_limit_exceeded' || wait)
      return 'Rate limit reached.' + wait;
  }
  if (status === 429 && provider === 'anthropic') {
    if (error?.details?.error_code === 'enforced_spend_limit_reached') return 'Spend limit reached. Check workspace limits.';
    return wait ? 'Rate limit reached.' + wait : 'Check rate and workspace spending limits.';
  }
  if (provider === 'openrouter') {
    if (status === 402) return error?.metadata?.limit_source === 'openrouter_in_flight_budget'
      ? 'In-flight spending limit reached. Check pending requests.' + wait
      : 'Insufficient credits. Check the account or API key balance.';
    if (status === 403) return 'Access restricted. Check permissions, privacy settings and guardrails.';
  }
  return status === 401 ? 'Credentials rejected.'
    : status === 403 ? 'Access denied. Check account permissions.'
    : status === 402 ? 'Check account credit or spending limits.'
    : status === 429 ? 'Rate or usage limit reached.' + wait
    : status === 400 ? 'Request rejected. Check the key and account, or restart the listing.'
    : status >= 300 && status < 400 ? 'Refused a redirect.'
    : 'Model listing unavailable.' + wait;
}

async function page(url, headers, signal, provider) {
  let response;
  try {
    response = await fetch(url, { headers, signal, redirect: 'manual' });
    if (response.ok) return await response.json();
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof SyntaxError) throw new ModelDiscoveryError('Invalid model list. Retry the lookup.');
    throw new ModelDiscoveryError('Could not reach ' + url.origin + '. Check the connection and retry.', true);
  }
  const status = response.status;
  const error = status === 429 || status === 402 ? (await response.json().catch(() => null))?.error : undefined;
  if (!response.bodyUsed) await response.body?.cancel();
  const reason = listingFailure(provider, status, error, response.headers.get('retry-after'));
  const id = response.headers.get('request-id') ?? response.headers.get('x-request-id');
  const request = id && /^[\w.-]{1,128}$/.test(id) ? ', request ' + id : '';
  throw new ModelDiscoveryError(reason + ' (HTTP ' + status + request + ')', status >= 500 || status === 408);
}

function rate(value) {
  if (value == null || value === '' || !Number.isFinite(Number(value)) || Number(value) < 0) return;
  return Number(value) * 1e6;
}

function displayRate(value) {
  return value == null ? '?' : '$' + value.toLocaleString('en-US', { maximumSignificantDigits: 8 });
}

export function describe(row) {
  const details = [];
  if (row.input != null || row.output != null) details.push(displayRate(row.input) + ' / ' + displayRate(row.output));
  if (row.text === false) details.push('not for text chat');
  if (row.tools !== undefined) details.push(row.tools ? 'tools' : 'no tools listed');
  if (row.structured !== undefined) details.push(row.structured ? 'structured output' : 'no structured output listed');
  if (row.maxOutput) details.push(row.maxOutput + ' output tokens');
  if (row.unavailable) details.push('unavailable to this account');
  return { ...row, details: details.join(' · ') };
}

const safe = value => typeof value === 'string' && value.trim() && !/[\p{Cc}\p{Cf}]/u.test(value);
const malformed = () => new ModelDiscoveryError('Incomplete model list. Retry the lookup.');

// Fill capability gaps on the same public service and exact ID only.
// A release snapshot never determines membership in a live list.
const indexes = new Map();
export function withCapabilities(provider, fields) {
  if (!catalog.providers[provider]) return fields;
  if (!indexes.has(provider))
    indexes.set(provider, new Map(catalog.providers[provider].map(row => [row.id, row])));
  const known = indexes.get(provider).get(fields.id);
  if (!known) return fields;
  return { ...fields, text: fields.text ?? known.text, tools: fields.tools ?? known.tools,
    structured: fields.structured ?? known.structured };
}

function model(provider, row) {
  const google = provider === 'google';
  const gateway = provider === 'gateway';
  const router = provider === 'openrouter';
  const id = google ? row?.name?.replace(/^models\//, '') : row?.id;
  if (!safe(id)) throw malformed();
  const name = row.displayName ?? row.display_name ?? row.name;
  const fields = { id, name: safe(name) ? name : id };
  if (google) {
    if (row.supportedGenerationMethods && !row.supportedGenerationMethods.includes('generateContent'))
      fields.text = false;
    fields.maxOutput = row.outputTokenLimit;
  } else if (gateway || router) {
    const params = row.supported_parameters;
    const outputs = router ? row.architecture?.output_modalities : row.modalities?.output;
    fields.text = (gateway && (row.type && row.type !== 'language' || id.endsWith('-batch'))) ||
      (router && row.endpoints && !row.endpoints.includes('/api/v1/chat/completions')) ? false : outputs?.includes('text');
    fields.tools = row.tags?.includes('tool-use') || params?.includes('tools');
    fields.structured = row.tags?.includes('structured-output') || params?.includes('structured_outputs');
    fields.input = rate(router ? row.pricing?.prompt : row.pricing?.input);
    fields.output = rate(router ? row.pricing?.completion : row.pricing?.output);
    fields.contextWindow = router ? row.context_length : row.context_window;
    fields.maxOutput = router ? row.top_provider?.max_completion_tokens : row.max_tokens;
    if (gateway) {
      fields.type = row.type;
      if (safe(row.owned_by) && !row.kind) fields.creator = row.owned_by;
      if (row.model_eligibility?.status === 'ineligible') fields.unavailable = true;
      if (Object.hasOwn(row.pricing?.service_tiers ?? {}, 'priority')) fields.priority = true;
      fields.effort = row.reasoning_options?.find(option => option.type === 'effort')?.values;
    }
  } else if (provider === 'anthropic') {
    fields.structured = row.capabilities?.structured_outputs?.supported;
    fields.maxOutput = row.max_tokens;
    if (row.capabilities?.effort)
      fields.effort = Object.entries(row.capabilities.effort).filter(([, option]) => option?.supported).map(([level]) => level);
  }
  return describe(withCapabilities(provider, fields));
}

const endpoints = {
  openai: 'https://api.openai.com/v1/models',
  anthropic: 'https://api.anthropic.com/v1/models?limit=1000',
  google: 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000',
  openrouter: 'https://openrouter.ai/api/v1/models',
  gateway: 'https://ai-gateway.vercel.sh/v1/models',
};

// Complete a single traversal before exposing any rows. Cursors are data,
// never URLs. See docs/model-controls.md#provider-discovery-and-exact-ids.
export async function discoverModels(provider, { signal, scope = provider === 'gateway' ? 'public' : 'account', credential } = {}) {
  if (!Object.hasOwn(providers, provider)) throw new ModelDiscoveryError('No model discovery for this provider.');
  const route = providers[provider];
  if (provider === 'chatgpt') {
    const { availableHelperModels } = await import(new URL('dist/src/models/auth/available-models.js', import.meta.resolve('eve/package.json')));
    try {
      const ids = await availableHelperModels('chatgpt', signal);
      return { provider, scope: 'account', source: 'Eve ChatGPT account', observedAt: new Date().toISOString(),
        models: ids.filter(safe).map(id => ({ id, name: id })) };
    } catch (error) {
      signal?.throwIfAborted();
      const denied = /Authentication failed \(40[13]\)/.test(error.message);
      throw new ModelDiscoveryError(denied ? 'ChatGPT denied access to the model list. Check your plan and account.'
        : /Codex|credential|signed in|revoked|expired/i.test(error.message) ? chatGptRecovery(error)
        : 'Could not load the ChatGPT model list. Check your connection and retry the list.');
    }
  }
  if (credential && credential !== route.key && credential !== 'HINDSIGHT_API_LLM_API_KEY')
    throw new ModelDiscoveryError('Choose a credential for this provider.');
  if (credential !== 'HINDSIGHT_API_LLM_API_KEY' && route.base && !publicBase(provider, privateInput(route.base)))
    throw new ModelDiscoveryError('Custom ' + route.base + ' configured. Public discovery is disabled. Enter an exact model ID.');
  if (!Object.hasOwn(endpoints, provider))
    throw new ModelDiscoveryError('No listing configured for this connection. Enter an exact model ID.');
  const url = new URL(endpoints[provider]);
  const headers = {};
  if (scope === 'public') {
    if (!route.publicList) throw new ModelDiscoveryError('This provider requires account access.');
  } else {
    const name = credential ?? route.key;
    const key = privateInput(name);
    if (!key?.trim()) throw new ModelDiscoveryError(name + ' is missing. Configure this connection or enter an exact model ID.');
    if (provider === 'google') headers['x-goog-api-key'] = key;
    else headers.Authorization = 'Bearer ' + key;
    if (provider === 'anthropic') headers['anthropic-version'] = '2026-10-21';
    if (provider === 'openrouter') url.pathname += '/user';
    if (provider === 'gateway') url.search = '?include_availability';
  }
  if (provider === 'openrouter') url.searchParams.set('output_modalities', 'all');
  const models = [];
  const cursors = new Set();
  const timeout = AbortSignal.timeout(20000);
  const request = signal ? AbortSignal.any([timeout, signal]) : timeout;
  try {
    for (;;) {
      const result = await page(url, headers, request, provider);
      const google = provider === 'google';
      const rows = google ? result.models : result.data;
      if (!Array.isArray(rows)) throw malformed();
      if (result.request_context_availability?.http?.status === 'unavailable')
        throw new ModelDiscoveryError('Gateway reports no HTTP access. Check your team configuration, verification and credit.');
      for (const row of rows) models.push(model(provider, row));
      if (google ? !result.nextPageToken : !result.has_more) break;
      const cursor = google ? result.nextPageToken : result.last_id;
      if (!safe(cursor) || cursors.has(cursor)) throw malformed();
      cursors.add(cursor);
      url.searchParams.set(google ? 'pageToken' : provider === 'openai' ? 'after' : 'after_id', cursor);
    }
  } catch (error) {
    signal?.throwIfAborted();
    if (timeout.aborted) throw new ModelDiscoveryError('The model lookup timed out.', true);
    if (error instanceof ModelDiscoveryError) throw error;
    throw malformed();
  }
  return { provider, source: url.origin + url.pathname, scope, observedAt: new Date().toISOString(), models };
}

export function languageModels({ models }, purpose = 'chat') {
  return models.filter(row => !row.unavailable && row.text !== false &&
    (purpose === 'memory' ? row.structured !== false : row.tools !== false));
}

export async function gatewayDefault(id, inventory, signal = AbortSignal.timeout(15000)) {
  const catalog = await page(new URL(endpoints.gateway + '/catalog'), {}, signal);
  if (!Array.isArray(catalog.models)) throw malformed();
  const slugs = new Set(catalog.models.filter(row => row.providers?.some(entry =>
    entry.providerModelId?.toLowerCase() === id.toLowerCase())).map(row => row.slug));
  if (slugs.size !== 1) return;
  return languageModels(inventory, 'memory').find(row => slugs.has(row.id) && row.structured === true);
}

export function modelListing(inventory, search) {
  const query = search?.toLowerCase();
  const models = languageModels(inventory).filter(row => !query || `${row.id} ${row.name}`.toLowerCase().includes(query));
  const priced = models.some(row => row.input != null || row.output != null);
  return { ...inventory, models, ...(priced ? { pricing: 'Base USD per million tokens (input / output). Rates may vary.' } : {}), access: 'Listing only. Account access and inference are unverified.' };
}

export async function listModels(provider, search, signal) {
  try {
    const inventory = await discoverModels(provider, { signal });
    return modelListing(inventory, search);
  } catch (error) {
    if (!(error instanceof ModelDiscoveryError)) throw error;
    return { provider, status: 'unavailable', next: error.message };
  }
}

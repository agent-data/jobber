import { privateInput, publicBase } from './direct-endpoints.mjs';
import { chatGptRecovery } from './chatgpt.mjs';

// Public listings describe inventory, not inference access or Eve runtime metadata.
// https://developers.openai.com/api/reference/resources/models/methods/list
// https://platform.claude.com/docs/en/api/models/list
// https://vercel.com/docs/ai-gateway/models-and-providers#dynamic-model-discovery
export class ModelDiscoveryError extends Error {}

async function page(url, headers, signal) {
  let response;
  try { response = await fetch(url, { headers, signal, redirect: 'error' }); }
  catch (error) {
    if (signal?.aborted) throw error;
    if (!(error instanceof TypeError)) throw error;
    throw new ModelDiscoveryError(`Model discovery could not reach ${url.origin}. Retry or enter an exact model ID.`, { cause: error });
  }
  if (!response.ok) {
    const requestId = response.headers.get('request-id') ?? response.headers.get('x-request-id');
    throw new ModelDiscoveryError(`Model discovery returned HTTP ${response.status}${requestId ? ` (request ${requestId})` : ''}. Check this provider's credentials and account, then retry or enter an exact ID.`);
  }
  let data;
  try { data = await response.json(); }
  catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    throw new ModelDiscoveryError('Model discovery returned invalid JSON. Retry or enter an exact model ID.', { cause: error });
  }
  if (!Array.isArray(data.data) || data.data.some(row => typeof row.id !== 'string' || !row.id)) {
    throw new ModelDiscoveryError('Model discovery did not return its documented model identifiers. Retry or enter an exact ID.');
  }
  return data;
}

// Gateway publishes base USD per token. Show only advertised capabilities
// and rates. Missing metadata says nothing about model compatibility.
// https://ai-sdk.dev/providers/ai-sdk-providers/ai-gateway
function modelDetails(provider, row) {
  const details = [];
  if (provider === 'gateway') {
    const { input, output } = row.pricing ?? {};
    const perMillion = rate => '$' + (Number(rate) * 1e6).toLocaleString('en-US',
      { maximumSignificantDigits: 8 });
    if ([input, output].every(value => value != null && value !== '' && Number.isFinite(Number(value))))
      details.push(perMillion(input) + ' / ' + perMillion(output));
    if (row.tags?.includes('tool-use')) details.push('tools');
    if (row.tags?.includes('structured-output')) details.push('structured output');
    if (row.tags?.includes('reasoning')) details.push('reasoning');
  } else if (provider === 'anthropic' && row.capabilities?.structured_outputs?.supported) {
    details.push('structured output');
  }
  return details.join(' · ');
}

export async function discoverModels(provider, { signal } = {}) {
  if (provider === 'chatgpt') {
    // Eve filters hidden models. Keep the account's order. This is an explicit
    // refresh and can renew a login. See docs/model-controls.md.
    const { availableHelperModels } = await import(new URL('dist/src/models/auth/available-models.js', import.meta.resolve('eve/package.json')));
    try {
      const ids = await availableHelperModels('chatgpt', signal);
      return { provider, source: 'Eve ChatGPT account', observedAt: new Date().toISOString(),
        models: ids.map(id => ({ id, name: id })) };
    } catch (error) {
      signal?.throwIfAborted();
      throw new ModelDiscoveryError(chatGptRecovery(error) + ' You can also enter an exact model ID.');
    }
  }
  const origin = { openai: 'https://api.openai.com', anthropic: 'https://api.anthropic.com', gateway: 'https://ai-gateway.vercel.sh' }[provider];
  if (!origin) throw new ModelDiscoveryError(`No model discovery is configured for this provider. Enter an exact ID with an installed provider.`);
  const url = new URL('/v1/models', origin);
  const headers = {};
  if (provider !== 'gateway') {
    const base = provider.toUpperCase() + '_BASE_URL';
    if (!publicBase(provider, privateInput(base)))
      throw new ModelDiscoveryError(`Custom ${base} configured. Public discovery is disabled for this connection. Enter an exact model ID.`);
    const name = provider.toUpperCase() + '_API_KEY';
    if (!process.env[name]) throw new ModelDiscoveryError(`${name} is missing. Configure this provider, or enter an exact model ID without checking access.`);
    headers.Authorization = `Bearer ${process.env[name]}`;
  }
  if (provider === 'anthropic') {
    headers['anthropic-version'] = '2026-10-21';
    url.searchParams.set('limit', '1000');
  }
  const models = [];
  let more;
  do {
    const result = await page(url, headers, signal);
    for (const row of result.data) {
      const effort = provider === 'gateway'
        ? row.reasoning_options?.find(option => option.type === 'effort')?.values
        : provider === 'anthropic' && row.capabilities?.effort
          ? Object.entries(row.capabilities.effort).filter(([, value]) => value?.supported === true).map(([key]) => key)
          : undefined;
      const details = modelDetails(provider, row);
      models.push({ id: row.id, name: row.display_name ?? row.name ?? row.id,
        ...(row.type ? { type: row.type } : {}), ...(details ? { details } : {}),
        ...(provider === 'gateway' && Object.hasOwn(row.pricing?.service_tiers ?? {}, 'priority') ? { priority: true } : {}),
        ...(row.context_window ?? row.max_input_tokens ? { contextWindow: row.context_window ?? row.max_input_tokens } : {}),
        ...(effort ? { effort } : {}),
      });
    }
    more = provider !== 'gateway' && result.has_more;
    if (more) {
      if (!result.last_id) throw new ModelDiscoveryError('The provider returned another page without its required cursor. Retry or enter an exact ID.');
      url.searchParams.set(provider === 'openai' ? 'after' : 'after_id', result.last_id);
    }
  } while (more);
  return { provider, source: `${origin}/v1/models`, observedAt: new Date().toISOString(),
    models: models.sort((a, b) => a.id.localeCompare(b.id)) };
}

export function languageModels({ provider, models }) {
  // Gateway identifies batch-only IDs separately from model type.
  // https://vercel.com/docs/ai-gateway/models-and-providers#filtering-models-by-type
  return models.filter(row => provider !== 'gateway' || (row.type === 'language' && !row.id.endsWith('-batch')));
}

export async function listModels(provider, search, signal) {
  try {
    const inventory = await discoverModels(provider, { signal });
    const query = search?.toLowerCase();
    const models = languageModels(inventory).filter(row => !query || `${row.id} ${row.name}`.toLowerCase().includes(query));
    return { ...inventory, models, access: 'Listing only. Account access and inference are unverified.' };
  } catch (error) {
    if (!(error instanceof ModelDiscoveryError)) throw error;
    return { provider, status: 'unavailable', next: error.message };
  }
}

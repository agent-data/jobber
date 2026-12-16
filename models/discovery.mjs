import { publicBase } from './direct-endpoints.mjs';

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

export async function discoverModels(provider, { signal } = {}) {
  if (provider === 'chatgpt') throw new ModelDiscoveryError('ChatGPT uses native development login. Public model discovery is unavailable here. Keep the current choice or enter an exact ID.');
  const origin = { openai: 'https://api.openai.com', anthropic: 'https://api.anthropic.com', gateway: 'https://ai-gateway.vercel.sh' }[provider];
  if (!origin) throw new ModelDiscoveryError(`No model discovery is configured for ${provider}. Enter an exact ID with an installed provider.`);
  const url = new URL('/v1/models', origin);
  const headers = {};
  if (provider !== 'gateway') {
    const base = provider.toUpperCase() + '_BASE_URL';
    if (!publicBase(provider, process.env[base]))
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
      models.push({ id: row.id, name: row.display_name ?? row.name ?? row.id,
        ...(row.type ? { type: row.type } : {}),
        ...(row.context_window ?? row.max_input_tokens ? { contextWindow: row.context_window ?? row.max_input_tokens } : {}),
        ...(effort ? { effort } : {}),
      });
    }
    more = provider === 'anthropic' && result.has_more;
    if (more) {
      if (!result.last_id) throw new ModelDiscoveryError('Anthropic returned another page without its required cursor. Retry or enter an exact ID.');
      url.searchParams.set('after_id', result.last_id);
    }
  } while (more);
  return { provider, source: `${origin}/v1/models`, observedAt: new Date().toISOString(),
    models: models.sort((a, b) => a.id.localeCompare(b.id)) };
}

export function languageModels({ provider, models }) {
  return models.filter(row => provider !== 'gateway' || !row.type || row.type === 'language');
}

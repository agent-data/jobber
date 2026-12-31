// Only temporary unavailability permits an explicitly selected public backup.
// Never surface response bodies, request headers or error causes in an Eve tool.
export class ModelDiscoveryError extends Error {
  constructor(message, temporary = false, status) {
    super(message);
    this.temporary = temporary;
    if (status) this.status = status;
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

export async function page(url, headers, signal, provider) {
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
  throw new ModelDiscoveryError(reason + ' (HTTP ' + status + request + ')', status >= 500 || status === 408, status);
}

export const safe = value => typeof value === 'string' && value.trim() && !/[\p{Cc}\p{Cf}]/u.test(value);
export const malformed = () => new ModelDiscoveryError('Incomplete model list. Retry the lookup.');

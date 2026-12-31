import { createRequire } from 'node:module';
import { privateInput as input } from './direct-endpoints.mjs';
import { profileCredentials, azureToken } from './cloud.mjs';
import { ModelDiscoveryError, page, safe, malformed } from './discovery-request.mjs';

const require = createRequire(import.meta.url);
const label = value => typeof value === 'string' && require('@ai-sdk/provider-utils').isValidHostnamePart(value);

function failure(error, route) {
  const listed = error instanceof ModelDiscoveryError;
  if (listed && ![401, 403].includes(error.status)) return error;
  const status = listed ? error.status : error?.$metadata?.httpStatusCode ?? error?.response?.status;
  // Keep page()'s redacted status and request ID. Never echo SDK text.
  const guidance = message => new ModelDiscoveryError((listed ? error.message + ' ' : '') + message, false, status);
  const code = error?.name;
  // AWS exposes the sign-in action through its credential provider error.
  // Only show our own instructions. SDK details can contain private paths.
  if (route.auth === 'profile' && code === 'CredentialsProviderError') {
    if (/aws sso login/i.test(error.message))
      return new ModelDiscoveryError('The AWS SSO session is missing or expired. Run aws sso login --profile PROFILE for the configured SSO profile, then retry.');
    if (/^Failed to load token from |^Your session has expired\. Please reauthenticate|^Unable to refresh credentials because of a change in your password|re-authenticate using .?aws login/i.test(error.message))
      return new ModelDiscoveryError('Check the AWS login cache and profile. Run aws login --profile PROFILE for the login profile if needed, then retry.');
    if (/Could not resolve credentials using profile/.test(error.message))
      return new ModelDiscoveryError('AWS profile missing or incomplete. Check the profile and shared files with aws configure list-profiles, then retry.');
    return new ModelDiscoveryError('AWS could not load this profile. Check its credential source, role and sign-in, then retry.');
  }
  const expired = ['ExpiredTokenException', 'ExpiredToken'].includes(code);
  if (status === 403 && !expired)
    return guidance('Check the selected account, location and listing permission. Inference requires separate permission.');
  if (route.auth === 'entra' && (status === 401 || code === 'CredentialUnavailableError'))
    return guidance('Check Azure CLI availability, tenant and subscription. Renew your own sign-in with az login if needed, then retry.');
  if (route.auth === 'adc') {
    // A failed OAuth refresh can return HTTP 400 before any list request.
    // https://developers.google.com/identity/protocols/oauth2#expiration
    const oauth = error?.response?.data;
    if (!status || status === 401 || oauth?.error === 'invalid_grant' || oauth?.error_subtype === 'invalid_rapt')
      return guidance(input('GOOGLE_APPLICATION_CREDENTIALS')
        ? 'Check the file selected by GOOGLE_APPLICATION_CREDENTIALS and renew its access, then retry.'
        : 'Check Google Application Default Credentials. If needed, gcloud auth application-default login replaces the shared local sign-in.' +
          (input('CLOUDSDK_CONFIG') ? ' Use the same CLOUDSDK_CONFIG directory.' : ''));
  }
  if (status === 401 || expired)
    return guidance(route.key ? 'Check or replace the selected API key, then retry.'
      : 'Check the selected AWS profile and renew its credential source, then retry.');
  return new ModelDiscoveryError('Cloud model list unavailable. Check the selected account, location and connection, then retry.',
    status >= 500 || status === 408 || ['TimeoutError', 'ENOTFOUND', 'ECONNRESET', 'ECONNREFUSED'].includes(code));
}

// Foundation models and system/application inference profiles accept
// different IDs. One regional traversal supplies both, with no row lookups.
async function bedrock(route, signal, key) {
  const { BedrockClient, ListFoundationModelsCommand, paginateListInferenceProfiles } = require('@aws-sdk/client-bedrock');
  const region = input('AWS_REGION');
  const client = new BedrockClient({ region, ignoreConfiguredEndpointUrls: true,
    ...(key ? { token: { token: key }, authSchemePreference: ['httpBearerAuth'] }
      : { credentials: profileCredentials(), authSchemePreference: ['sigv4'] }) });
  try {
    const options = { abortSignal: signal };
    const { modelSummaries } = await client.send(new ListFoundationModelsCommand({}), options);
    if (!Array.isArray(modelSummaries)) throw malformed();
    const rows = [];
    const foundation = new Map();
    for (const entry of modelSummaries) {
      const text = entry.outputModalities?.includes('TEXT');
      const claude = entry.providerName === 'Anthropic';
      foundation.set(entry.modelId, { text, claude });
      if (route.publisher === 'anthropic' && !claude) continue;
      rows.push({ id: entry.modelId, name: entry.modelName, text });
    }
    const pages = paginateListInferenceProfiles({ client }, {}, options);
    const seen = new Set();
    for await (const result of pages) {
      if (result.nextToken && seen.has(result.nextToken)) throw malformed();
      seen.add(result.nextToken);
      for (const entry of result.inferenceProfileSummaries ?? []) {
        const model = foundation.get(entry.models?.[0]?.modelArn?.split('/').at(-1));
        if (route.publisher === 'anthropic' && !model?.claude) continue;
        rows.push({ id: entry.inferenceProfileId, name: entry.inferenceProfileName, text: model?.text });
      }
    }
    return { source: 'Bedrock models and inference profiles', models: rows };
  } finally { client.destroy(); }
}

async function mantle(signal, key) {
  const region = input('AWS_REGION');
  const url = new URL('https://bedrock-mantle.' + region + '.api.aws/v1/models');
  let headers;
  if (key) headers = { Authorization: 'Bearer ' + key };
  else {
    const { AwsV4Signer } = require('aws4fetch');
    const credentials = await profileCredentials()();
    ({ headers } = await new AwsV4Signer({ url, method: 'GET', region, service: 'bedrock-mantle', ...credentials }).sign());
  }
  const { data } = await page(url, headers, signal);
  if (!Array.isArray(data)) throw malformed();
  return { source: 'Bedrock Mantle', models: data.map(({ id }) => ({ id })) };
}

// Publisher GETs omit the project prefix in Google's own SDK. Identify
// these candidates separately from tuned endpoints and deployment access.
async function vertex(route, signal) {
  const { GoogleAuth } = require('google-auth-library');
  const projectId = input('GOOGLE_VERTEX_PROJECT');
  const location = input('GOOGLE_VERTEX_LOCATION');
  const host = location === 'global' ? 'aiplatform.googleapis.com' : ['us', 'eu'].includes(location)
    ? 'aiplatform.' + location + '.rep.googleapis.com' : location + '-aiplatform.googleapis.com';
  const auth = new GoogleAuth({ projectId, scopes: ['https://www.googleapis.com/auth/cloud-platform'] });
  const prefix = 'publishers/' + route.publisher + '/models';
  const url = new URL('https://' + host + '/v1beta1/' + prefix);
  const headers = await auth.getRequestHeaders(url);
  const rows = [];
  const cursors = new Set();
  for (;;) {
    const result = await page(url, headers, signal);
    for (const item of result.publisherModels ?? []) {
      if (!item.name?.startsWith(prefix + '/')) throw malformed();
      rows.push({ id: item.name.slice(prefix.length + 1), name: item.displayName });
    }
    if (!result.nextPageToken) break;
    if (!safe(result.nextPageToken) || cursors.has(result.nextPageToken)) throw malformed();
    cursors.add(result.nextPageToken);
    url.searchParams.set('pageToken', result.nextPageToken);
  }
  return { source: 'Vertex Model Garden · publisher catalog, project access unverified', models: rows };
}

async function azure(signal) {
  const subscription = input('AZURE_SUBSCRIPTION_ID');
  const group = input('AZURE_RESOURCE_GROUP');
  if (!subscription || !group)
    throw new ModelDiscoveryError('Listing Azure deployments needs a subscription ID and resource group. Enter the exact deployment name or add those settings in setup.');
  const resource = input('AZURE_RESOURCE_NAME');
  const url = new URL('https://management.azure.com/subscriptions/' + encodeURIComponent(subscription) +
    '/resourceGroups/' + encodeURIComponent(group) + '/providers/Microsoft.CognitiveServices/accounts/' + resource + '/deployments?api-version=2024-10-01');
  const token = await azureToken('https://management.azure.com/.default')();
  const rows = [];
  const seen = new Set();
  for (;;) {
    const result = await page(url, { Authorization: 'Bearer ' + token }, signal);
    if (!Array.isArray(result.value)) throw malformed();
    for (const entry of result.value) rows.push({ id: entry.name, name: entry.properties?.model?.name });
    if (!result.nextLink) break;
    const next = URL.parse(result.nextLink);
    if (!next || next.origin !== url.origin || next.pathname !== url.pathname || seen.has(next.search)) throw malformed();
    seen.add(url.search);
    url.search = next.search;
  }
  return { source: 'Azure OpenAI deployments', models: rows };
}

export async function cloudInventory(route, signal) {
  for (const name of route.required)
    if (!input(name)?.trim()) throw new ModelDiscoveryError('Set ' + name + ' in setup before listing models.');
  const key = route.key && input(route.key)?.trim();
  if (route.key && !key) throw new ModelDiscoveryError('Set ' + route.key + ' for this connection.');
  for (const field of ['AWS_REGION', 'GOOGLE_VERTEX_LOCATION', 'AZURE_RESOURCE_NAME'])
    if (route.required.includes(field) && !label(input(field))) throw new ModelDiscoveryError('Check ' + field + ' before listing models.');
  try {
    let list;
    switch (route.catalog) {
      case 'bedrock': list = await bedrock(route, signal, key); break;
      case 'mantle': list = await mantle(signal, key); break;
      case 'vertexai': list = await vertex(route, signal); break;
      case 'azure': list = await azure(signal); break;
    }
    for (const row of list.models) {
      if (!safe(row.id)) throw malformed();
      if (!safe(row.name)) row.name = row.id;
    }
    return list;
  } catch (error) {
    signal.throwIfAborted();
    throw failure(error, route);
  }
}

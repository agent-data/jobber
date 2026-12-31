import { createRequire } from 'node:module';
import { openAIEnvironment, privateInput } from './direct-endpoints.mjs';
import { providers, providerNames, connectionURL, ollamaCloud } from './connections.mjs';
export * from './connections.mjs';

// Node 24+ loads these synchronous package exports on first use. Keep
// settings validation and publication inside the same synchronous lock.
// Package and export names come only from reviewed connection definitions.
const require = createRequire(import.meta.url);

export function eveDefault(provider) {
  const route = providers[provider];
  if (route?.helper) return require(route.client)[route.helper]().modelId;
}

// Never allow an unrelated bearer key to win over a selected profile or
// application-default credential. Both SDKs consult the environment for
// omitted keys. The installed factories treat an explicit empty key as off.
function clientOptions(route, id) {
  const apiKey = route.key && privateInput(route.key);
  function requiredKey() {
    if (!apiKey?.trim()) throw new Error('Set ' + route.key + ' for this connection.');
    return apiKey;
  }
  switch (route.auth) {
    case 'compatible':
      return { name: route.id, baseURL: connectionURL(route.id),
        apiKey: route.optionalKey ? apiKey : requiredKey, includeUsage: true,
        supportsStructuredOutputs: route.supportsStructuredOutputs && !(route.catalog === 'ollama' && ollamaCloud(id)) };
    case 'open-responses':
      return { name: route.id, url: connectionURL(route.id), apiKey };
    case 'profile': {
      const { fromIni } = require('@aws-sdk/credential-provider-ini');
      return { apiKey: '', credentialProvider: fromIni({ profile: privateInput('AWS_PROFILE') }) };
    }
    case 'key':
    case 'aws-key':
    case 'express':
      // An absent key must not select a legacy variable or system identity.
      return { apiKey: requiredKey };
    case 'adc':
      return route.id === 'vertexai' ? { apiKey: '' } : {};
    case 'entra': {
      const { AzureCliCredential, getBearerTokenProvider } = require('@azure/identity');
      const credential = new AzureCliCredential({
        tenantId: privateInput('AZURE_TENANT_ID'), subscription: privateInput('AZURE_SUBSCRIPTION_ID'),
      });
      return { tokenProvider: getBearerTokenProvider(credential, 'https://cognitiveservices.azure.com/.default') };
    }
    default:
      return { apiKey, ...(route.base && { baseURL: connectionURL(route.id) }) };
  }
}

function languageModel(route, id) {
  if (route.client === 'gateway') return id;
  const sdk = require(route.client);
  if (route.helper) {
    const model = sdk[route.helper](id);
    return route.id === 'openai' ? directOpenAI(model) : model;
  }
  const provider = sdk[route.factory](clientOptions(route, id));
  return provider[route.method ?? 'languageModel'](route.id === 'google' ? id.replace(/^models\//, '') : id);
}

function directOpenAI(model) {
  // Preserve Eve's ID validation and normalization. A custom Responses
  // endpoint must use its paired key, never Eve's development login.
  const { OPENAI_BASE_URL: baseURL, OPENAI_API_KEY: key } = openAIEnvironment();
  if (baseURL === undefined) return model;
  return require('@ai-sdk/openai').createOpenAI({ baseURL, apiKey() {
    if (!key?.trim()) throw new Error('Set OPENAI_API_KEY alongside OPENAI_BASE_URL for this custom connection.');
    return key;
  } }).responses(model.modelId);
}

function selectedRoute(provider, review) {
  if (!Object.hasOwn(providers, provider))
    throw new Error('This provider has no installed Jobber model adapter. Installed adapters: ' + providerNames.join(', ') + '.');
  const route = providers[provider];
  if (!review) for (const field of route.required) {
    if (!privateInput(field)?.trim()) throw new Error('Set ' + field + ' for ' + route.name + '.');
  }
  return route;
}

// Eve validates and normalizes its three helper IDs. Other provider IDs
// stay opaque. A setup review can still explain missing connection fields.
export function validateModelAdapter(selection, review = false) {
  const route = selectedRoute(selection.provider, review);
  if (route.helper) require(route.client)[route.helper](selection.model);
}

// Plain strings route through Gateway; direct helper instances retain native auth.
// https://eve.dev/docs/agent-config#set-the-model
export function nativeSelection(selection) {
  const model = languageModel(selectedRoute(selection.provider), selection.model);
  return { model, reasoning: selection.reasoning,
    ...(selection.provider === 'gateway' && selection.speed === 'fast'
      ? { modelOptions: { providerOptions: { gateway: { serviceTier: 'priority' } } } } : {}),
    ...(selection.modelContextWindowTokens === undefined ? {} : { modelContextWindowTokens: selection.modelContextWindowTokens }) };
}

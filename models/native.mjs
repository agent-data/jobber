import { google } from '@ai-sdk/google';
import { openrouter } from '@openrouter/ai-sdk-provider';
import { createOpenAI } from '@ai-sdk/openai';
import { openAIEnvironment } from './direct-endpoints.mjs';
import { openai, chatgpt } from 'eve/models/openai';
import { anthropic } from 'eve/models/anthropic';

// Keep the route separate from the model creator. Hindsight calls Google's
// Gemini API "gemini". Gateway uses its compatible OpenAI endpoint in memory.
// See docs/model-controls.md#implementation-contracts.
export const providers = {
  openai: { name: 'OpenAI', key: 'OPENAI_API_KEY', model: directOpenAI, base: 'OPENAI_BASE_URL' },
  anthropic: { name: 'Anthropic', key: 'ANTHROPIC_API_KEY', model: anthropic, base: 'ANTHROPIC_BASE_URL' },
  gateway: { name: 'Vercel AI Gateway', key: 'AI_GATEWAY_API_KEY', model: id => id, publicList: true },
  chatgpt: { name: 'ChatGPT', model: chatgpt },
  google: { name: 'Google Gemini', key: 'GOOGLE_GENERATIVE_AI_API_KEY', model: id => google(id.replace(/^models\//, '')), memory: 'gemini' },
  openrouter: { name: 'OpenRouter', key: 'OPENROUTER_API_KEY', model: id => openrouter.chat(id), publicList: true },
};
export const providerNames = Object.keys(providers);
export const providerKeys = Object.fromEntries(Object.entries(providers)
  .filter(([, route]) => route.key).map(([name, route]) => [name, route.key]));

function directOpenAI(id) {
  // Preserve Eve's ID validation and normalization. A custom Responses
  // endpoint must use its paired key, never Eve's development login.
  const model = openai(id);
  const { OPENAI_BASE_URL: baseURL, OPENAI_API_KEY: key } = openAIEnvironment();
  if (baseURL === undefined) return model;
  return createOpenAI({ baseURL, apiKey() {
    if (!key?.trim()) throw new Error('Set OPENAI_API_KEY alongside OPENAI_BASE_URL for this custom connection.');
    return key;
  } }).responses(model.modelId);
}

// Plain strings route through Gateway; direct helper instances retain native auth.
// https://eve.dev/docs/agent-config#set-the-model
export function nativeSelection(selection) {
  if (!Object.hasOwn(providers, selection.provider))
    throw new Error('This provider has no installed Jobber model adapter. Installed adapters: ' + providerNames.join(', ') + '.');
  const model = providers[selection.provider].model(selection.model);
  return { model, reasoning: selection.reasoning,
    ...(selection.provider === 'gateway' && selection.speed === 'fast'
      ? { modelOptions: { providerOptions: { gateway: { serviceTier: 'priority' } } } } : {}),
    ...(selection.modelContextWindowTokens === undefined ? {} : { modelContextWindowTokens: selection.modelContextWindowTokens }) };
}

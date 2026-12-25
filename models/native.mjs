import { createOpenAI } from '@ai-sdk/openai';
import { openAIEnvironment } from './direct-endpoints.mjs';
import { openai, chatgpt } from 'eve/models/openai';
import { anthropic } from 'eve/models/anthropic';

// Plain strings route through Gateway; direct helper instances retain native auth.
// https://eve.dev/docs/agent-config#set-the-model
export function nativeSelection(selection) {
  let model;
  switch (selection.provider) {
    case 'openai': {
      // Preserve Eve's ID validation and normalization. A custom Responses
      // endpoint must use its paired key, never Eve's development login.
      model = openai(selection.model);
      const { OPENAI_BASE_URL: baseURL, OPENAI_API_KEY: key } = openAIEnvironment();
      if (baseURL !== undefined) model = createOpenAI({ baseURL, apiKey() {
        if (!key?.trim()) throw new Error('Set OPENAI_API_KEY alongside OPENAI_BASE_URL for this custom connection.');
        return key;
      } }).responses(model.modelId);
      break;
    }
    case 'anthropic': model = anthropic(selection.model); break;
    case 'chatgpt': model = chatgpt(selection.model); break;
    case 'gateway': model = selection.model; break;
    default: throw new Error(`This provider has no installed Jobber model adapter. Installed adapters: openai, anthropic, gateway, chatgpt. Adding another provider is a separate setup change.`);
  }
  return { model, reasoning: selection.reasoning,
    ...(selection.provider === 'gateway' && selection.speed === 'fast'
      ? { modelOptions: { providerOptions: { gateway: { serviceTier: 'priority' } } } } : {}),
    ...(selection.modelContextWindowTokens === undefined ? {} : { modelContextWindowTokens: selection.modelContextWindowTokens }) };
}

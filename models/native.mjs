import { openai, chatgpt } from 'eve/models/openai';
import { anthropic } from 'eve/models/anthropic';

// Plain strings route through Gateway; direct helper instances retain native auth.
// https://eve.dev/docs/agent-config#set-the-model
export function nativeSelection(selection) {
  let model;
  switch (selection.provider) {
    case 'openai': model = openai(selection.model); break;
    case 'anthropic': model = anthropic(selection.model); break;
    case 'chatgpt': model = chatgpt(selection.model); break;
    case 'gateway': model = selection.model; break;
    default: throw new Error(`Provider ${selection.provider} has no installed Jobber model adapter. Installed adapters: openai, anthropic, gateway, chatgpt. Adding another provider is a separate setup change.`);
  }
  return { model, reasoning: selection.reasoning,
    ...(selection.modelContextWindowTokens === undefined ? {} : { modelContextWindowTokens: selection.modelContextWindowTokens }) };
}

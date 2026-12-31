import { connections } from './connections.mjs';

// Ordinary picker choices only. Unknown fields, saved selections, full catalog
// and exact IDs stay available. See docs/model-controls.md.
export function modelLimit(provider, row, role = 'chat', memory) {
  if (row.unavailable) return 'Unavailable to this account';
  if (row.text === false) return 'No text generation';
  if (role === 'memory') {
    const client = memory?.client ?? connections[provider]?.hindsight;
    // These clients send at least the retain budget. OpenAI-compatible
    // and LiteLLM clients can lower it for individual models.
    if (['anthropic', 'gemini', 'vertexai', 'openai-responses', 'xai-oauth'].includes(client)
        && row.maxOutput > 0 && row.maxOutput < memory?.maxCompletion)
      return 'Output limit below the memory request of ' + memory.maxCompletion + ' tokens';
    // Hindsight can put the schema in the prompt. Its Bedrock client
    // can also turn a response schema into a tool through LiteLLM.
    if (row.structured === false && client !== 'anthropic' && client !== 'deepseek' &&
        !(client === 'bedrock' && row.tools !== false) &&
        !(memory?.structuredOutputInPrompt && ['litellm', 'litellmrouter', 'bedrock'].includes(client)))
      return 'No structured output for memory';
    return;
  }
  if (role !== 'quick' && row.tools === false) return 'No tool support';
  if ((role === 'main' || role === 'quick') && row.structured === false &&
      !(connections[provider]?.quickJsonTool && row.tools !== false))
    return 'No structured output for quick review';
}

export function languageModels({ provider, models }, role, memory) {
  return models.filter(row => !modelLimit(provider, row, role, memory));
}

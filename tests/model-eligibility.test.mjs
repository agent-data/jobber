import assert from 'node:assert/strict';
import test from 'node:test';
import { datedCatalog, languageModels, modelLimit, withCapabilities } from '../models/discovery.mjs';

function listed(provider, id, role, memory) {
  const inventory = datedCatalog(provider);
  assert.ok(inventory.models.some(row => row.id === id), 'Check the released catalog for ' + id);
  return languageModels(inventory, role, memory).some(row => row.id === id);
}

test('a direct model with tools but no schema is an ordinary main choice only with independent quick review', () => {
  // https://developers.openai.com/api/docs/models/gpt-5.4-pro
  const id = 'gpt-5.4-pro';
  assert.equal(listed('openai', id, 'main'), false);
  assert.equal(listed('openai', id, 'quick'), false);
  assert.equal(listed('openai', id, 'chat'), true);
  assert.equal(listed('openai', id, 'deep'), true);
});

test('QuiverAI’s Responses adapter supports chat with a separate quick model and deep review', async () => {
  const { quiveraiModelCapabilities } = await import('@ai-sdk/quiverai');
  const { provider, modelId, endpoints } = quiveraiModelCapabilities('arrow-2');
  assert.equal(endpoints.responses.capabilities.tools.usage, true);
  assert.equal(endpoints.responses.capabilities.objectGeneration, false);
  const row = withCapabilities(provider, { id: modelId });
  assert.match(modelLimit(provider, row, 'main'), /structured output for quick review/);
  assert.match(modelLimit(provider, row, 'quick'), /structured output for quick review/);
  assert.equal(modelLimit(provider, row, 'chat'), undefined);
  assert.equal(modelLimit(provider, row, 'deep'), undefined);
});

test('quick review and memory accept a structured text model without chat tools', () => {
  const id = 'bytedance/ui-tars-1.5-7b';
  assert.equal(listed('openrouter', id, 'chat'), false);
  assert.equal(listed('openrouter', id, 'quick'), true);
  assert.equal(listed('openrouter', id, 'memory'), true);
});

test('a missing structured-output flag keeps the route selectable', () => {
  assert.equal(listed('google', 'deep-research-max-preview-04-2026', 'main'), true);
});

test('memory compares output room on clients that send the retain budget without a lower cap', () => {
  const id = 'gemma-4-26b-a4b-it';
  assert.equal(listed('google', id, 'memory', { client: 'gemini', maxCompletion: 64000 }), false);
  assert.equal(listed('google', id, 'memory', { client: 'gemini', maxCompletion: 32000 }), true);
  assert.equal(listed('google', id, 'chat'), true);
  // Hindsight's OpenAI-compatible client caps the gpt-4.1 family at 32000.
  assert.equal(listed('openai', 'gpt-4.1', 'memory', { client: 'openai', maxCompletion: 64000 }), true);
});

test('an OpenAI model ID keeps the same output limit in a list and the dated catalog', () => {
  const provider = 'openai-responses';
  const { id, maxOutput } = datedCatalog(provider).models.find(row => row.id === 'gpt-4.1');
  assert.equal(maxOutput, 32768);
  const row = withCapabilities(provider, { id });
  assert.equal(row.maxOutput, maxOutput);
  const budget = { maxCompletion: 64000 };
  assert.equal(listed(provider, id, 'memory', budget), false);
  assert.match(modelLimit(provider, row, 'memory', budget), /Output limit.*64000/);
  assert.equal(modelLimit(provider, row, 'memory', { maxCompletion: maxOutput }), undefined);
  assert.equal(modelLimit('openai', withCapabilities('openai', { id }), 'memory', budget), undefined);
});

test('MiniMax stays selectable when the SDK can encode the decision as a JSON tool', () => {
  const inventory = datedCatalog('minimax');
  const row = inventory.models.find(item => item.id === 'MiniMax-M4');
  assert.equal(row.tools, true);
  assert.equal(row.structured, false);
  assert.ok(languageModels(inventory, 'main').includes(row));
  assert.ok(languageModels(inventory, 'quick').includes(row));
  // The managed client uses a separate OpenAI-compatible route.
  assert.match(modelLimit('minimax', row, 'memory'), /structured output for memory/);
});

test('a LiteLLM schema in the prompt changes only memory eligibility', () => {
  const id = 'north-mini-code-1-0';
  assert.equal(listed('cohere', id, 'memory'), false);
  assert.equal(listed('cohere', id, 'memory', { structuredOutputInPrompt: true }), true);
  assert.equal(listed('cohere', id, 'main'), false);
});

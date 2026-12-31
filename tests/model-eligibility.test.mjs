import assert from 'node:assert/strict';
import test from 'node:test';
import { languageModels } from '../models/discovery.mjs';
import catalog from '../models/public-catalog.json' with { type: 'json' };

function listed(provider, id, role, memory) {
  const models = catalog.providers[provider];
  assert.ok(models.some(row => row.id === id), 'Check the released catalog for ' + id);
  return languageModels({ provider, models }, role, memory).some(row => row.id === id);
}

test('a direct model with tools but no schema is an ordinary main choice only with independent quick review', () => {
  // https://developers.openai.com/api/docs/models/gpt-5.4-pro
  const id = 'gpt-5.4-pro';
  assert.equal(listed('openai', id, 'main'), false);
  assert.equal(listed('openai', id, 'quick'), false);
  assert.equal(listed('openai', id, 'chat'), true);
  assert.equal(listed('openai', id, 'deep'), true);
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

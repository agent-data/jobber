import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { first, main, specialist } from './model-catalog.mjs';
import { assessQuick, quickDecision } from '../agent/lib/quick.ts';

const throughGateway = { ...main, provider: 'gateway', model: first.slug };

test('quick review selects the language model on the chosen connection without opening a session or requesting credentials', () => {
  for (const [selection, provider] of [
    [main, 'openai.responses.decision'],
    [specialist, 'anthropic.messages.decision'],
    [{ ...main, provider: 'chatgpt' }, 'codex.responses.decision'],
    [throughGateway, 'gateway.decision'],
    // Same model creator, distinct public provider IDs. See docs/model-controls.md.
    [{ ...main, provider: 'google', model: 'gemini-2.5-flash-lite' }, 'google.generative-ai.decision'],
    [{ ...main, provider: 'openrouter', model: 'google/gemini-2.5-flash-lite' }, 'openrouter.decision'],
  ]) {
    const { model } = quickDecision(selection);
    assert.equal(model.provider, provider);
    assert.equal(model.modelId, selection.model);
    assert.ok(model.supportedQuestionTypes.includes('choice'));
  }
});

test('direct OpenAI quick reviews opt out of Responses storage', () => {
  assert.equal(quickDecision(main).providerOptions?.openai?.store, false);
});

test('quick review refuses to substitute standard Gateway auth for Eve’s development connection', t => {
  const { EVE_DEV, EVE_MODEL_CONNECTION } = process.env;
  t.after(() => {
    if (EVE_DEV === undefined) delete process.env.EVE_DEV; else process.env.EVE_DEV = EVE_DEV;
    if (EVE_MODEL_CONNECTION === undefined) delete process.env.EVE_MODEL_CONNECTION; else process.env.EVE_MODEL_CONNECTION = EVE_MODEL_CONNECTION;
  });
  process.env.EVE_DEV = '1';
  process.env.EVE_MODEL_CONNECTION = 'vercel-cli';
  assert.throws(() => quickDecision(throughGateway), /Gateway.*eve dev.*npm run start/);
});

test('a custom language provider cannot redirect Gateway quick review', async t => {
  const { openai } = await import('@ai-sdk/openai');
  const previous = globalThis.AI_SDK_DEFAULT_PROVIDER;
  t.after(() => { globalThis.AI_SDK_DEFAULT_PROVIDER = previous; });
  globalThis.AI_SDK_DEFAULT_PROVIDER = openai;
  assert.throws(() => quickDecision(throughGateway), /Gateway.*custom default provider/);
});

// A clean subprocess cannot inherit the developer’s provider keys or Eve
// development login. The catalog entry is real data, never sent for inference.
function uncredentialedReview(selection) {
  return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { assessQuick } from './agent/lib/quick.ts';
    const result = await assessQuick(${JSON.stringify(selection)}, ${JSON.stringify(first)}, new AbortController().signal);
    console.log(JSON.stringify(result));
  `], { cwd: new URL('../', import.meta.url), env: {}, encoding: 'utf8' }));
}

test('unavailable Anthropic quick review identifies its own credential and produces no judgment', () => {
  const result = uncredentialedReview(specialist);
  assert.equal(result.status, 'failed');
  assert.match(result.issue, /ANTHROPIC_API_KEY/);
  assert.match(result.error.message, /ANTHROPIC_API_KEY/);
  assert.equal('answers' in result, false);
});

test('an incompatible direct model ID produces an actionable configuration failure', () => {
  // A real Gateway slug is not a direct Anthropic model ID.
  const result = uncredentialedReview({ ...specialist, model: throughGateway.model });
  assert.equal(result.status, 'failed');
  assert.match(result.issue, /provider and model ID/);
  assert.match(result.error.message, /Anthropic model ID/);
  assert.equal('answers' in result, false);
});

test('a cancelled decision propagates the original reason instead of recording a failed review', async () => {
  const signal = AbortSignal.abort();
  await assert.rejects(assessQuick(main, first, signal), error => error === signal.reason);
});

test('Gateway priority follows the requested speed into quick review', () => {
  assert.equal(quickDecision({ ...throughGateway, speed: 'fast' }).providerOptions?.gateway?.serviceTier, 'priority');
  assert.deepEqual(quickDecision({ ...throughGateway, speed: 'standard' }).providerOptions.gateway, { has: ['structured-output'] });
  assert.deepEqual(quickDecision(throughGateway).providerOptions.gateway, { has: ['structured-output'] });
});

test('only language-model quick reviews ask each gateway for support on the chosen route', async () => {
  const { nativeSelection } = await import('../models/native.mjs');
  const router = { ...main, provider: 'openrouter', model: 'google/gemini-2.5-flash-lite' };
  const priority = { ...throughGateway, speed: 'fast' };
  assert.deepEqual(quickDecision(priority).providerOptions.gateway,
    { serviceTier: 'priority', has: ['structured-output'] });
  assert.deepEqual(quickDecision(router).providerOptions.openrouter, { provider: { require_parameters: true } });
  assert.deepEqual(nativeSelection(priority).modelOptions.providerOptions.gateway, { serviceTier: 'priority' });
  assert.equal(nativeSelection(router).modelOptions, undefined);
  assert.deepEqual(quickDecision(main).providerOptions, { openai: { store: false } });
  assert.equal(quickDecision(specialist).providerOptions, undefined);
});

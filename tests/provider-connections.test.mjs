import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import test from 'node:test';

// Use a fresh Node module cache so earlier tests cannot hide a cold import.
function inspect(source) {
  return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', source], {
    cwd: new URL('../', import.meta.url), env: { TMPDIR: process.env.TMPDIR }, encoding: 'utf8',
  }));
}

test('opening model controls does not load inference clients', () => {
  const clients = inspect(`
    import { registerHooks } from 'node:module';
    const clients = new Set();
    registerHooks({ load(url, context, next) {
      const match = url.match(/node_modules\\/(@ai-sdk\\/[^/]+|@openrouter\\/[^/]+|eve\\/dist\\/src\\/vendor\\/ai-sdk-[^/]+\\.js)/);
      if (match && !['@ai-sdk/provider', '@ai-sdk/provider-utils'].includes(match[1])) clients.add(match[1]);
      return next(url, context);
    } });
    await import('./scripts/model-picker.mjs');
    console.log(JSON.stringify([...clients]));
  `);
  assert.deepEqual(clients, []);
});

// Provider-qualified IDs are real Groq model IDs. A slash does not imply
// that the owner chose Gateway or an OpenAI connection.
test('offline Groq setup preserves the complete model ID through review and settings', () => {
  const { saved, review } = inspect(`
    import { mkdtempSync } from 'node:fs';
    import { join } from 'node:path';
    import { execFileSync } from 'node:child_process';
    import { tmpdir } from 'node:os';
    const env = { JOBBER_HOME: mkdtempSync(join(tmpdir(), 'jobber-groq-')),
      JOBBER_HINDSIGHT_MODE: 'external', npm_config_offline: 'true', EVE_TELEMETRY_DISABLED: '1' };
    const run = (...args) => execFileSync(process.execPath, ['scripts/jobber.mjs', ...args], { env, encoding: 'utf8' });
    const args = ['--provider', 'groq', '--model', 'openai/gpt-oss-120b'];
    run('setup', ...args);
    const saved = JSON.parse(run('models', 'show'));
    const review = JSON.parse(run('setup', '--json', ...args));
    console.log(JSON.stringify({ saved, review }));
  `);
  for (const role of ['main', 'quick', 'deep']) {
    assert.equal(saved.effective[role].model, 'openai/gpt-oss-120b');
    assert.equal(saved.effective[role].provider, 'groq');
  }
  assert.ok(review.missing.includes('GROQ_API_KEY'));
  assert.equal(review.modelReadiness.quick.status, 'adapter-constructed');
});

// IDs are examples in the installed SDK providers' model catalogs, never
// defaults. Model construction does not establish access or inference.
test('ordinary SDK clients accept native IDs offline without routing through Gateway', async () => {
  const { nativeSelection } = await import('../models/native.mjs');
  const examples = {
    alibaba: 'qwen3.7-max', baseten: 'deepseek-ai/DeepSeek-R1-0528', cerebras: 'gpt-oss-120b',
    cohere: 'command-a-03-2025', deepinfra: '01-ai/Yi-34B-Chat', deepseek: 'deepseek-flash',
    fireworks: 'accounts/fireworks/models/deepseek-v3', gmicloud: 'Qwen/Qwen3.8-Max', groq: 'openai/gpt-oss-120b',
    huggingface: 'meta-llama/Llama-3.1-8B-Instruct', meta: 'muse-wonder-1.0', minimax: 'minimax-m3',
    mistral: 'magistral-medium-latest', moonshotai: 'moonshot-v1-8k', perplexity: 'perplexity/sonar', quiverai: 'arrow-2',
    subquadratic: 'subq-snap-1.3', tencent: 'glm-5.3-flash', togetherai: 'moonshotai/Kimi-K2.5',
    xai: 'grok-4.6', zai: 'glm-5.3',
  };
  for (const [provider, id] of Object.entries(examples)) {
    const { model } = nativeSelection({ provider, model: id, reasoning: 'provider-default' });
    assert.equal(model.modelId, id, provider);
    assert.equal(model.specificationVersion, 'v4', provider);
    assert.equal(typeof model.doStream, 'function', provider);
    assert.equal(typeof model.doGenerate, 'function', provider);
    assert.doesNotMatch(model.provider, /gateway/i);
  }
});

test('profile, key and sign-in routes select their own cloud clients without signing in', () => {
  const result = inspect(`
    import { nativeSelection } from './models/native.mjs';
    // Local constructor settings from the provider documentation. No account lookup.
    Object.assign(process.env, { AWS_PROFILE: 'default', AWS_REGION: 'us-east-1', ANTHROPIC_AWS_WORKSPACE_ID: 'your_workspace_id',
      GOOGLE_VERTEX_PROJECT: 'my-project', GOOGLE_VERTEX_LOCATION: 'us-central1',
      AZURE_RESOURCE_NAME: 'your-resource-name' });
    const models = {};
    for (const [provider, id] of Object.entries({
      bedrock: 'openai.gpt-oss-120b-1:0', 'bedrock-anthropic': 'us.anthropic.claude-sonnet-4-5-20250929-v1:0',
      'bedrock-mantle': 'openai.gpt-oss-120b', 'anthropic-aws': 'claude-sonnet-4-6',
      vertexai: 'gemini-2.5-flash', 'vertexai-anthropic': 'claude-sonnet-4-6',
      'vertexai-xai': 'xai/grok-4.1-fast-reasoning', 'vertexai-maas': 'deepseek-ai/deepseek-v3.2-maas',
      azure: 'o3-mini', 'azure-entra': 'o3-mini',
    })) {
      const { model } = nativeSelection({ provider, model: id, reasoning: 'provider-default' });
      models[provider] = model.provider;
    }
    console.log(JSON.stringify(models));
  `);
  assert.match(result.bedrock, /bedrock/);
  assert.notEqual(result['bedrock-anthropic'], result['anthropic-aws']);
  assert.notEqual(result['bedrock-mantle'], result.bedrock);
  assert.match(result.vertexai, /vertex/);
  assert.match(result['vertexai-anthropic'], /anthropic/);
  assert.match(result['vertexai-xai'], /xai/);
  assert.match(result['vertexai-maas'], /maas/);
  assert.match(result.azure, /azure/);
  assert.equal(result['azure-entra'], result.azure);
});

test('compatible servers retain their own model IDs and require an explicit remote address', () => {
  const result = inspect(`
    import { nativeSelection, connectionIdentity } from './models/native.mjs';
    function selected(provider) {
      return nativeSelection({ provider, model: 'gpt-oss:20b', reasoning: 'provider-default' }).model;
    }
    const errors = [];
    for (const id of ['custom', 'open-responses', 'volcano']) {
      try { selected(id); } catch (error) { errors.push(error.message); }
    }
    const first = connectionIdentity('ollama');
    process.env.OLLAMA_BASE_URL = 'http://127.0.0.1:11434/v1';
    const model = selected('ollama');
    console.log(JSON.stringify({ errors, moved: first !== connectionIdentity('ollama'),
      provider: model.provider, model: model.modelId }));
  `);
  assert.deepEqual(result.errors.map(message => message.match(/[A-Z_]+URL/)?.[0]),
    ['JOBBER_CUSTOM_BASE_URL', 'OPEN_RESPONSES_URL', 'VOLCANO_BASE_URL']);
  assert.equal(result.moved, true);
  assert.equal(result.provider, 'ollama.chat');
  assert.equal(result.model, 'gpt-oss:20b');
});

test('setup asks for missing addresses and cloud references without making server keys mandatory', () => {
  const result = inspect(`
    import { mkdtempSync } from 'node:fs';
    import { join } from 'node:path';
    import { execFileSync } from 'node:child_process';
    import { tmpdir } from 'node:os';
    const env = { JOBBER_HOME: mkdtempSync(join(tmpdir(), 'jobber-connections-')),
      JOBBER_HINDSIGHT_MODE: 'external', EVE_TELEMETRY_DISABLED: '1' };
    const missing = (provider, model) => JSON.parse(execFileSync(process.execPath,
      ['scripts/jobber.mjs', 'setup', '--json', '--provider', provider, '--model', model],
      { env, encoding: 'utf8' })).missing;
    console.log(JSON.stringify({ local: missing('ollama', 'gpt-oss:20b'),
      custom: missing('custom', 'gpt-oss:20b'), aws: missing('bedrock', 'openai.gpt-oss-120b-1:0') }));
  `);
  assert.deepEqual(result.local, ['AGENT_DATA_API_KEY']);
  assert.ok(result.custom.includes('JOBBER_CUSTOM_BASE_URL'));
  assert.ok(result.aws.includes('AWS_REGION') && result.aws.includes('AWS_PROFILE'));
  assert.ok(!result.aws.includes('AWS_BEARER_TOKEN_BEDROCK'));
});

test('restart comparison binds even a keyless client to the effective address and profile', () => {
  const result = inspect(`
    import { randomBytes } from 'node:crypto';
    import { mkdtempSync } from 'node:fs';
    import { join } from 'node:path';
    import { tmpdir } from 'node:os';
    process.env.JOBBER_HOME = mkdtempSync(join(tmpdir(), 'jobber-restart-'));
    process.env.JOBBER_HINDSIGHT_MODE = 'external';
    const { execFileSync } = await import('node:child_process');
    execFileSync(process.execPath, ['scripts/jobber.mjs', 'setup', '--provider', 'ollama', '--model', 'gpt-oss:20b']);
    const { settings, eveEnvironment } = await import('./scripts/settings.mjs');
    const { launchInputs } = await import('./scripts/activation.mjs');
    const { values } = settings();
    const env = eveEnvironment(values.hindsight);
    const password = randomBytes(24);
    const baseline = launchInputs(values, env, password);
    const compare = () => launchInputs(values, env, password, baseline.salt).chat;
    const stable = compare();
    env.OLLAMA_BASE_URL = 'http://127.0.0.1:11434/v1';
    env.AWS_PROFILE = 'default';
    env.AWS_REGION = 'us-east-1';
    const changed = compare();
    env.AWS_REGION = 'us-west-2';
    console.log(JSON.stringify({ initial: baseline.chat, stable, changed, other: compare() }));
  `);
  assert.deepEqual(result.initial, result.stable);
  assert.ok(result.initial.ollama);
  assert.notEqual(result.initial.ollama, result.changed.ollama);
  assert.equal(result.initial.lmstudio, result.changed.lmstudio);
  assert.notEqual(result.changed.bedrock, result.other.bedrock);
  assert.ok(!JSON.stringify(result).includes('127.0.0.1'));
});

test('legacy Hindsight Z.AI keeps its own grant and Volcano requires an explicit Ark address', () => {
  const result = inspect(`
    import { generationEnvironment, memoryConnection } from './scripts/managed-memory.mjs';
    const legacy = memoryConnection('zai');
    let failure;
    try { generationEnvironment({ provider: 'volcano' }); }
    catch (error) { failure = error.message; }
    console.log(JSON.stringify({ legacy, failure }));
  `);
  assert.notEqual(result.legacy.credential, 'ZAI_API_KEY');
  assert.match(result.failure, /HINDSIGHT_API_LLM_BASE_URL/);
});

test('discovery uses the selected catalog operation and credential, including keyless servers', () => {
  const result = inspect(`
    const requests = [];
    globalThis.fetch = async (url, init) => {
      const headers = new Headers(init.headers);
      requests.push([String(url), headers.get('authorization'), init.redirect]);
      throw new DOMException('Stop before network access.', 'AbortError');
    };
    const { discoverModels } = await import('./models/discovery.mjs');
    process.env.OPENAI_API_KEY = 'other account';
    process.env.COHERE_API_KEY = 'cohere input';
    process.env.FIREWORKS_API_KEY = 'fireworks input';
    process.env.XAI_API_KEY = 'xai input';
    process.env.QUIVERAI_API_KEY = 'quiver input';
    process.env.HINDSIGHT_API_LLM_API_KEY = 'memory input';
    process.env.OLLAMA_CLOUD_API_KEY = 'other service';
    for (const provider of ['xai', 'cohere', 'fireworks', 'quiverai', 'ollama'])
      await discoverModels(provider).catch(() => {});
    await discoverModels('xai', { credential: 'HINDSIGHT_API_LLM_API_KEY' }).catch(() => {});
    await discoverModels('xai', { credential: 'OPENAI_API_KEY' }).catch(() => {});
    console.log(JSON.stringify(requests));
  `);
  assert.deepEqual(result, [
    ['https://api.x.ai/v1/models', 'Bearer xai input', 'manual'],
    ['https://api.cohere.com/v1/models?page_size=1000', 'Bearer cohere input', 'manual'],
    ['https://api.fireworks.ai/v1/accounts/fireworks/models?pageSize=200', 'Bearer fireworks input', 'manual'],
    ['https://api.quiver.ai/v1/models', 'Bearer quiver input', 'manual'],
    ['http://localhost:11434/api/tags', null, 'manual'],
    ['https://api.x.ai/v1/models', 'Bearer memory input', 'manual'],
  ]);
});

// Observe the native request at dispatch, aborting before any I/O. No model
// response, local server or cloud account is simulated.
test('hosted compatible routes cannot send an anonymous request or inherit an unrelated key', () => {
  const result = inspect(`
    const requests = [];
    const errors = {};
    globalThis.fetch = async (url, init) => {
      requests.push([String(url), new Headers(init.headers).has('authorization')]);
      throw new DOMException('Stop before network access.', 'AbortError');
    };
    const { nativeSelection } = await import('./models/native.mjs');
    process.env.TOGETHER_AI_API_KEY = 'local input';
    process.env.OPENAI_API_KEY = 'local input';
    for (const [provider, model] of Object.entries({
      requesty: 'openai/gpt-4.1', atlas: 'deepseek-ai/DeepSeek-V3-0324',
      'ollama-cloud': 'gpt-oss:120b', togetherai: 'moonshotai/Kimi-K2.5', ollama: 'gpt-oss:20b'
    })) {
      const selected = nativeSelection({ provider, model, reasoning: 'provider-default' });
      try {
        await selected.model.doGenerate({ prompt: [{ role: 'user', content: [{ type: 'text', text: 'Check access.' }] }] });
      } catch (error) { errors[provider] = error.message; }
    }
    console.log(JSON.stringify({ errors, requests }));
  `);
  assert.deepEqual(result.requests, [['http://localhost:11434/v1/chat/completions', false]]);
  assert.match(result.errors.requesty, /REQUESTY_API_KEY/);
  assert.match(result.errors.atlas, /ATLAS_API_KEY/);
  assert.match(result.errors['ollama-cloud'], /OLLAMA_CLOUD_API_KEY/);
  assert.match(result.errors.togetherai, /TOGETHER_API_KEY/);
});

test('saved Bedrock keys remain on their reviewed region and ignore later shell and project redirects', () => {
  const result = inspect(`
    import { mkdtempSync, writeFileSync } from 'node:fs';
    import { join } from 'node:path';
    import { tmpdir } from 'node:os';
    import { execFileSync } from 'node:child_process';
    process.env.JOBBER_HOME = mkdtempSync(join(tmpdir(), 'jobber-bedrock-'));
    writeFileSync(join(process.env.JOBBER_HOME, '.env'),
      'AWS_BEARER_TOKEN_BEDROCK=local\\nAWS_REGION=us-east-1\\n', { mode: 0o600 });
    process.env.AWS_ENDPOINT_URL = 'http://localhost:8888';
    process.env.AWS_ENDPOINT_URL_BEDROCK_RUNTIME = 'http://localhost:8889';
    process.env.AWS_REGION = 'us-west-2';
    const { eveEnvironment } = await import('./scripts/settings.mjs');
    const env = eveEnvironment({ url: 'http://127.0.0.1:8888' });
    env.AWS_ENDPOINT_URL ??= 'http://localhost:8890';
    env.AWS_ENDPOINT_URL_BEDROCK_RUNTIME ??= 'http://localhost:8891';
    const output = execFileSync(process.execPath, ['--input-type=module', '-e', \`
      globalThis.fetch = async (url, init) => {
        console.log(JSON.stringify([new URL(url).origin, new Headers(init.headers).has('authorization')]));
        throw new DOMException('Stop before dispatch.', 'AbortError');
      };
      const { nativeSelection } = await import('./models/native.mjs');
      const { model } = nativeSelection({ provider: 'bedrock-key', model: 'openai.gpt-oss-120b-1:0' });
      await model.doGenerate({ prompt: [{ role: 'user', content: [{ type: 'text', text: 'Check access.' }] }] })
        .catch(error => { if (error.name !== 'AbortError') throw error; });
    \`], { env, encoding: 'utf8' });
    console.log(output);
  `);
  assert.deepEqual(result, ['https://bedrock-runtime.us-east-1.amazonaws.com', true]);
});

test('the model guide lists the current choices, access methods and both role IDs', () => {
  const guide = execFileSync(process.execPath, ['scripts/provider-guide.mjs'], { encoding: 'utf8' });
  assert.equal(guide, readFileSync('docs/model-providers.md', 'utf8'));
});

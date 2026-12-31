import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const home = () => mkdtempSync(join(tmpdir(), 'jobber-server-'));
function run(directory, program, env = {}) {
  return execFileSync(process.execPath, ['--input-type=module', '-e', program], {
    env: { HOME: directory, JOBBER_HOME: directory, ...env }, encoding: 'utf8',
  }).trim();
}

test('a private server edit can be discarded or saved keyless without a shell key following it after restart', () => {
  const directory = home();
  const shell = { JOBBER_CUSTOM_BASE_URL: 'http://localhost:11434/v1', JOBBER_CUSTOM_API_KEY: 'local input' };
  const inspect = `
    import { eveEnvironment, fromShell } from './scripts/settings.mjs';
    const env = eveEnvironment({ url: 'http://127.0.0.1:8888' });
    console.log([env.JOBBER_CUSTOM_BASE_URL, !!env.JOBBER_CUSTOM_API_KEY, fromShell('JOBBER_CUSTOM_BASE_URL')].join(' '));
  `;
  const draft = `
    import { privateInputs } from './scripts/setup-credentials.mjs';
    const inputs = privateInputs();
    const values = { JOBBER_CUSTOM_BASE_URL: 'http://localhost:1234/v1', JOBBER_CUSTOM_API_KEY: '' };
    inputs.stage(values);
  `;
  assert.equal(run(directory, draft + 'inputs.discard(Object.keys(values));' + inspect, shell),
    'http://localhost:11434/v1 true true');
  run(directory, draft + 'inputs.save(Object.keys(values));', shell);
  assert.equal(run(directory, inspect, shell), 'http://localhost:1234/v1 false false');
});

// Cancel the installed clients before dispatch. No model result or account
// is simulated. The provider option affects the serialized question schema.
test('structured quick reviews send q0 to known compatible protocols and leave other servers alone', () => {
  const result = run(home(), `
    import { assessQuick } from './agent/lib/quick.ts';
    const formats = [];
    for (const [provider, model] of [
      ['requesty', 'openai/gpt-4.1'], ['requesty-eu', 'openai/gpt-4.1'],
      ['ollama', 'gpt-oss:20b'], ['lmstudio', 'google/gemma-4-26b-a4b'], ['llama-server', 'gpt-oss:20b'],
      ['ollama-cloud', 'gpt-oss:120b'], ['ollama', 'gpt-oss:120b-cloud'], ['custom', 'gpt-oss:20b'],
    ]) {
      const controller = new AbortController();
      globalThis.fetch = async (url, init) => {
        const format = JSON.parse(init.body).response_format;
        formats.push([new URL(url).hostname, format.type, format.json_schema?.schema.required]);
        controller.abort();
        controller.signal.throwIfAborted();
      };
      try {
        await assessQuick({ provider, model, reasoning: 'provider-default' }, 'Check access.', controller.signal);
      } catch (error) {
        if (error !== controller.signal.reason) throw error;
      }
    }
    console.log(JSON.stringify(formats));
  `, { REQUESTY_API_KEY: 'local input', REQUESTY_EU_API_KEY: 'local input',
    OLLAMA_CLOUD_API_KEY: 'local input', JOBBER_CUSTOM_BASE_URL: 'http://127.0.0.1:1/v1' });
  assert.deepEqual(JSON.parse(result), [
    ...['router.requesty.ai', 'router.eu.requesty.ai', 'localhost', 'localhost', 'localhost']
      .map(host => [host, 'json_schema', ['q0']]),
    ...['ollama.com', 'localhost', '127.0.0.1'].map(host => [host, 'json_object', null]),
  ]);
});

// Stop before dispatch to observe that an unavailable inventory never
// replaces a turn choice. The real-server checks are in docs/model-controls.md.
test('serving checks use the selected local model only and preserve owner limits and choices', () => {
  const operations = run(home(), `
    import { servingSelection } from './models/server-context.mjs';
    const attempts = [];
    globalThis.fetch = async (url, options) => {
      attempts.push([String(url), options.body && JSON.parse(options.body), options.redirect, !!options.signal]);
      throw Error('Stop before dispatch');
    };
    for (const [provider, model, modelContextWindowTokens] of [
      ['ollama', 'gpt-oss:20b'], ['ollama', 'gpt-oss'], ['lmstudio', 'google/gemma-4-26b-a4b'],
      ['llama-server', 'gpt-oss:20b'], ['ollama', 'gpt-oss:20b', 8192], ['ollama', 'gpt-oss:120b-cloud'],
      ['ollama', 'gpt-oss:120b:cloud'], ['ollama-cloud', 'gpt-oss:120b'], ['custom', 'gpt-oss:20b'],
    ]) {
      const choice = { provider, model, modelContextWindowTokens };
      if (choice !== await servingSelection(choice, new AbortController().signal, true))
        throw Error('lost model selection');
    }
    console.log(JSON.stringify(attempts));
  `, { OLLAMA_BASE_URL: 'http://127.0.0.1:1/ollama/v1', JOBBER_CUSTOM_BASE_URL: 'http://127.0.0.1:1/v1' });
  assert.deepEqual(JSON.parse(operations), [
    ['http://127.0.0.1:1/ollama/api/show', { model: 'gpt-oss:20b:local' }, 'error', true],
    ['http://127.0.0.1:1/ollama/api/show', { model: 'gpt-oss:latest:local' }, 'error', true],
    ['http://localhost:1234/api/v1/models', null, 'error', true],
    ['http://localhost:8080/v1/models', null, 'error', true],
  ]);
});

test('managed memory uses its chosen address and key for listing and generation', () => {
  const inspect = `
    import './scripts/settings.mjs';
    import { discoverModels } from './models/discovery.mjs';
    import { generationEnvironment, memoryConnection } from './scripts/managed-memory.mjs';
    const operations = [];
    globalThis.fetch = async (url, options) => {
      operations.push([String(url), Boolean(new Headers(options.headers).get('authorization'))]);
      throw Error('Stop before dispatch');
    };
    for (const provider of ['custom', 'ollama']) {
      const { credential } = memoryConnection(provider);
      const child = generationEnvironment({ provider });
      operations.push([child.HINDSIGHT_API_LLM_PROVIDER, child.HINDSIGHT_API_LLM_BASE_URL, !!child.HINDSIGHT_API_LLM_API_KEY]);
      try { await discoverModels(provider, { credential }); } catch {}
    }
    console.log(JSON.stringify(operations));
  `;
  const chat = 'http://127.0.0.1:1/server/v1';
  const memory = 'http://localhost:11434/v1';
  const env = { JOBBER_CUSTOM_BASE_URL: chat, JOBBER_CUSTOM_API_KEY: 'local input', OLLAMA_API_KEY: 'local input' };
  assert.deepEqual(JSON.parse(run(home(), inspect, env)), [
    ['openai', chat, true], [chat + '/models', true],
    ['ollama', memory, true], ['http://localhost:11434/api/tags', true],
  ]);
  assert.deepEqual(JSON.parse(run(home(), inspect, { ...env, HINDSIGHT_API_LLM_BASE_URL: memory })), [
    ['lmstudio', memory, false], [memory + '/models', false],
    ['ollama', memory, false], ['http://localhost:11434/api/tags', false],
  ]);
});

test('a separate llama.cpp key cannot default to Hindsight’s LM Studio server', () => {
  const result = run(home(), `
    import { generationEnvironment } from './scripts/managed-memory.mjs';
    try { generationEnvironment({ provider: 'llama-server' }); }
    catch (error) { console.log(error.message); }
  `, { HINDSIGHT_API_LLM_API_KEY: 'local input' });
  assert.match(result, /HINDSIGHT_API_LLM_BASE_URL/);
});

test('a saved chat server cannot silently replace a separate memory server supplied at launch', () => {
  for (const key of ['local input', '']) {
    const directory = home();
    const result = run(directory, `
      import { privateInputs } from './scripts/setup-credentials.mjs';
      const inputs = privateInputs();
      const values = { JOBBER_CUSTOM_BASE_URL: 'http://localhost:11434/v1', JOBBER_CUSTOM_API_KEY: '' };
      inputs.stage(values);
      try {
        inputs.save(Object.keys(values), { hindsight: { mode: 'managed', provider: 'custom' } });
      } catch (error) { console.log(error.message); }
    `, { HINDSIGHT_API_LLM_BASE_URL: 'http://localhost:1234/v1', HINDSIGHT_API_LLM_API_KEY: key });
    assert.match(result, /separate memory/);
  }
});

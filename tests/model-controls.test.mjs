import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { first, main, setupArgs, switched, specialist } from './model-catalog.mjs';

import { withCapabilities, languageModels } from '../models/discovery.mjs';
import catalog from '../models/public-catalog.json' with { type: 'json' };

test('a matching Google ID supplies missing tool metadata without adding catalog rows', () => {
  const image = 'gemini-2.5-flash-image';
  const lite = 'gemini-2.5-flash-lite';
  const rows = [image, lite].map(id => withCapabilities('google', { id }));
  assert.deepEqual(rows.map(row => row.id), [image, lite]);
  assert.deepEqual(languageModels({ models: rows }).map(row => row.id), [lite]);
  assert.equal(withCapabilities('openrouter', { id: image }).tools, undefined);
  const live = catalog.providers.google.find(row => row.id === lite);
  assert.equal(withCapabilities('google', live).tools, live.tools);
});

const appRoot = fileURLToPath(new URL('../', import.meta.url));
function installation(t) {
  const home = mkdtempSync(join(tmpdir(), 'jobber-model-control-'));
  const previous = process.env.JOBBER_HOME;
  process.env.JOBBER_HOME = home;
  t.after(() => { if (previous === undefined) delete process.env.JOBBER_HOME; else process.env.JOBBER_HOME = previous; });
  execFileSync(process.execPath, [join(appRoot, 'scripts/jobber.mjs'), ...setupArgs], { env: { ...process.env, JOBBER_HINDSIGHT_MODE: 'external' } });
  return home;
}
function show(home) {
  return JSON.parse(execFileSync(process.execPath, [join(appRoot, 'scripts/jobber.mjs'), 'models', 'show'], {
    env: { ...process.env, JOBBER_HOME: home }, encoding: 'utf8',
  }));
}

test('conversational control saves the shared main choice and reports when it applies', async t => {
  const home = installation(t);
  const { default: tool } = await import('../agent/tools/model_settings.ts');
  const input = tool.inputSchema.parse({ operation: 'set', role: 'main',
    selection: switched });
  const result = await tool.execute(input);
  assert.equal(result.status, 'saved');
  assert.equal(result.scope, 'shared');
  assert.equal(result.applies, 'subsequent-turns');
  assert.equal(result.currentTurn, 'Keeps its selected model.');
  assert.deepEqual(show(home).effective.main, switched);
  assert.equal((await tool.execute(input)).status, 'unchanged');
});

test('conversational control preserves a deep override until follow-main is requested', async t => {
  installation(t);
  const { default: tool } = await import('../agent/tools/model_settings.ts');
  const call = input => tool.execute(tool.inputSchema.parse(input));
  await call({ operation: 'set', role: 'deep', selection: specialist });
  await call({ operation: 'set', role: 'main', selection: switched });
  assert.deepEqual((await call({ operation: 'show' })).effective.deep,
    specialist);
  const followed = await call({ operation: 'follow_main' });
  assert.deepEqual(followed.saved.deep, { followMain: true });
  assert.deepEqual(followed.effective.deep, switched);
});

async function pickerInputs(t, entries) {
  const { PassThrough, Writable } = await import('node:stream');
  const input = new PassThrough();
  let transcript = '';
  let index = 0;
  const output = new Writable({ write(chunk, _, done) {
    transcript += chunk.toString();
    if (index < entries.length && chunk.toString().includes(entries[index][0])) {
      const keys = entries[index++][1];
      setImmediate(() => input.write(keys));
    }
    done();
  } });
  t.after(() => { input.destroy(); output.destroy(); });
  return { input, output, signal: AbortSignal.timeout(5000), transcript: () => transcript };
}

test('release types override text-shaped output on embeddings, transcription and reranking', async () => {
  const { datedCatalog } = await import('../models/discovery.mjs');
  for (const [provider, id] of [['openai', 'text-embedding-3-large'], ['groq', 'whisper-large-v3'],
    ['gateway', 'cohere/rerank-v4-pro']]) {
    const inventory = datedCatalog(provider);
    const row = inventory.models.find(item => item.id === id);
    assert.ok(row);
    assert.equal(withCapabilities(provider, { id }).text, false);
    for (const role of ['main', 'chat', 'quick', 'deep', 'memory'])
      assert.ok(!languageModels(inventory, role).includes(row));
  }
});

test('Perplexity requests the Agent API key without showing the old Sonar catalog', async t => {
  const { datedCatalog, listModels } = await import('../models/discovery.mjs');
  const name = 'PERPLEXITY_API_KEY';
  const key = process.env[name];
  delete process.env[name];
  t.after(() => { if (key !== undefined) process.env[name] = key; });
  const result = await listModels('perplexity');
  assert.match(result.next, /PERPLEXITY_API_KEY.*exact model ID/);
  assert.equal(datedCatalog('perplexity'), undefined);
});

test('command and conversational lists expose the same dated full catalog on a manual connection', async t => {
  const { default: tool } = await import('../agent/tools/model_settings.ts');
  const { modelCommand } = await import('../scripts/models.mjs');
  const provider = 'minimax';
  const run = async role => {
    const command = await modelCommand(['list', '--provider', provider, ...(role ? ['--role', role] : [])]);
    const reply = await tool.execute(tool.inputSchema.parse({ operation: 'list', provider, role }));
    assert.deepEqual(reply, command);
    assert.equal(reply.source, 'Models.dev');
    assert.equal(reply.observedAt, catalog.observedAt);
    assert.match(reply.access, /unverified/);
    return reply.models.map(row => row.id);
  };
  const ids = catalog.providers.minimax.map(row => row.id);
  assert.deepEqual(await run('all'), ids);
  assert.deepEqual(await run(), ids);
  await assert.rejects(modelCommand(['list', '--provider', provider, '--role', 'other']), /main.*deep.*all/);
});

test('a service without a verified list offers its own dated public names, even without a key', async t => {
  const { pickModelChoice } = await import('../scripts/model-picker.mjs');
  const ui = await pickerInputs(t, [
    ['Model provider', 'MiniMax\x1b[B \r'], ['MiniMax-M2', '\x1b'],
  ]);
  assert.equal(await pickModelChoice(undefined, ui), null);
  assert.match(ui.transcript(), /Models\.dev.*dated \d{4}-\d{2}-\d{2}\.\r?\nAccess and inference unverified\./);
  assert.match(ui.transcript(), /MiniMax-M2/);
  assert.match(ui.transcript(), /Browse all models/);
  assert.match(ui.transcript(), /Enter a model ID/);
  assert.doesNotMatch(ui.transcript(), /Reading MiniMax|with undefined/);
});

test('the model picker accepts an exact ID without credentials', async t => {
  const { pickSelection } = await import('../scripts/model-picker.mjs');
  const key = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  t.after(() => { if (key !== undefined) process.env.OPENAI_API_KEY = key; });
  const ui = await pickerInputs(t, [
    ['Model provider', 'OpenAI (API key)\x1b[B \r'], ['Enter a model ID', '\x1b[B \r'],
    ['Exact model ID', main.model + '\r'], ['Reasoning', '\r'],
  ]);
  assert.deepEqual(await pickSelection(undefined, ui), main, ui.transcript());
  assert.match(ui.transcript(), /OPENAI_API_KEY/);
});

test('the model picker accepts no provider or model on Enter alone', async t => {
  const { pickSelection } = await import('../scripts/model-picker.mjs');
  const ui = await pickerInputs(t, [['Model provider', '\r'], ['Press Space', '\x1b']]);
  assert.equal(await pickSelection(undefined, ui), null);
});

test('picker saves an exact model ID when provider discovery lacks credentials', async t => {
  const home = installation(t);
  const key = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  t.after(() => { if (key !== undefined) process.env.OPENAI_API_KEY = key; });
  const ui = await pickerInputs(t, [
    ['Model role', '\r'], ['Model provider', 'OpenAI (API key)\x1b[B \r'], ['Enter a model ID', '\x1b[B \r'],
    ['Exact model ID', switched.model + '\r'], ['Reasoning', 'low\r'],
  ]);
  const { modelPicker } = await import('../scripts/model-picker.mjs');
  const result = await modelPicker(ui);
  assert.equal(result.status, 'saved', ui.transcript());
  assert.match(ui.transcript(), /OPENAI_API_KEY/);
  assert.deepEqual(show(home).effective.main, switched);
});

test('the public picker command directs noninteractive callers to the scriptable control', t => {
  const home = installation(t);
  assert.throws(() => execFileSync(process.execPath, [join(appRoot, 'scripts/jobber.mjs'), 'models', 'pick'], {
    env: { ...process.env, JOBBER_HOME: home }, encoding: 'utf8', stdio: 'pipe',
  }), error => /interactive terminal.*models set/s.test(error.stderr));
});

test('cancelling the picker after entering a model preserves the saved choices', async t => {
  const home = installation(t);
  const before = show(home);
  const key = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  t.after(() => { if (key !== undefined) process.env.OPENAI_API_KEY = key; });
  const ui = await pickerInputs(t, [
    ['Model role', '\r'], ['Model provider', 'OpenAI (API key)\x1b[B \r'], ['Enter a model ID', '\x1b[B \r'],
    ['Exact model ID', switched.model + '\r'], ['Reasoning', '\x1b'],
  ]);
  const { modelPicker } = await import('../scripts/model-picker.mjs');
  const result = await modelPicker(ui);
  assert.equal(result.status, 'cancelled', ui.transcript());
  assert.deepEqual(show(home), before);
});

test('keeping the current picker choices preserves its explicit context override', async t => {
  const home = installation(t);
  // An ordinary user setting, using the token count in retained Gateway metadata.
  execFileSync(process.execPath, [join(appRoot, 'scripts/jobber.mjs'), 'models', 'set', '--role', 'main',
    '--provider', 'openai', '--model', main.model, '--reasoning', 'medium', '--context-window', String(first.contextWindowTokens)], { env: process.env });
  const before = show(home);
  const key = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  t.after(() => { if (key !== undefined) process.env.OPENAI_API_KEY = key; });
  const ui = await pickerInputs(t, [
    ['Model role', '\r'], ['Model provider', ' \r'],
    ['Reasoning', '\r'],
  ]);
  const { modelPicker } = await import('../scripts/model-picker.mjs');
  const result = await modelPicker(ui);
  assert.equal(result.status, 'unchanged', ui.transcript());
  assert.deepEqual(show(home), before);
});

test('conversational control surfaces unsupported providers without replacing the saved selection', async t => {
  const home = installation(t);
  const before = show(home);
  const { default: tool } = await import('../agent/tools/model_settings.ts');
  const input = tool.inputSchema.parse({ operation: 'set', role: 'main',
    selection: { provider: 'uninstalled-provider', model: main.model, reasoning: 'medium' } });
  assert.throws(() => tool.execute(input), /has no installed Jobber model adapter/);
  assert.deepEqual(show(home), before);
});

test('setup reviews a ChatGPT plan without an API key and identifies a separate quick review override', t => {
  const home = installation(t);
  const env = { JOBBER_HOME: home, JOBBER_HINDSIGHT_MODE: 'external', PATH: process.env.PATH };
  function review(options) {
    return JSON.parse(execFileSync(process.execPath, [join(appRoot, 'scripts/jobber.mjs'), 'setup', '--json',
      '--provider', 'chatgpt', '--model', main.model, '--channel', 'terminal'], {
      env: { ...env, ...options }, encoding: 'utf8',
    }));
  }
  const plan = review();
  assert.deepEqual(plan.missing, ['AGENT_DATA_API_KEY']);
  assert.match(plan.notices.join(' '), /npm run models -- login/);
  assert.deepEqual(plan.models.quick, plan.models.main);
  assert.deepEqual(plan.models.deep, plan.models.main);
  assert.equal('OPENAI_API_KEY' in plan.credentials, false);
  const mixed = review({ JOBBER_QUICK_MODEL: switched.model });
  assert.equal(mixed.models.quick.provider, 'openai');
  assert.ok(mixed.missing.includes('OPENAI_API_KEY'));
  assert.match(mixed.notices.join(' '), /JOBBER_QUICK_MODEL/);
  assert.deepEqual(show(home).effective.main, main);
});

test('ChatGPT sign-in requires a private interactive terminal and keeps the saved choice', t => {
  const home = installation(t);
  const before = show(home);
  assert.throws(() => execFileSync(process.execPath, [join(appRoot, 'scripts/jobber.mjs'), 'models', 'login'], {
    env: { ...process.env, JOBBER_HOME: home }, encoding: 'utf8', stdio: 'pipe',
  }), error => /private terminal.*npm run models -- login/s.test(error.stderr) && !error.stdout);
  assert.deepEqual(show(home), before);
});

test('conversational model search reports a missing direct key and preserves the saved choice', async t => {
  const home = installation(t);
  const before = show(home);
  const key = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  t.after(() => { if (key !== undefined) process.env.OPENAI_API_KEY = key; });
  const { default: tool } = await import('../agent/tools/model_settings.ts');
  const result = await tool.execute(tool.inputSchema.parse({ operation: 'list', provider: 'openai', search: main.model }));
  assert.equal(result.status, 'unavailable');
  assert.match(result.next, /OPENAI_API_KEY.*exact model ID/);
  assert.deepEqual(show(home), before);
});

test('ChatGPT sign-in needs a private terminal before picking a model', async t => {
  if (process.stdin.isTTY && process.stderr.isTTY) return t.skip('Never begin live sign-in');
  const { pickSelection } = await import('../scripts/model-picker.mjs');
  const ui = await pickerInputs(t, [
    ['Model provider', 'ChatGPT\x1b[B \r'], ['Back to providers', '\x1b'],
  ]);
  assert.equal(await pickSelection(undefined, ui), null);
  assert.match(ui.transcript(), /private terminal to sign in/);
  assert.doesNotMatch(ui.transcript(), /Signed in to ChatGPT|Reading ChatGPT|Enter a model ID/);
});

test('a Gateway speed request and context limit survive a reasoning change from a conversation', async t => {
  const home = installation(t);
  const cli = [join(appRoot, 'scripts/jobber.mjs'), 'models', 'set', '--role', 'main',
    '--provider', 'gateway', '--model', first.slug];
  execFileSync(process.execPath, [...cli, '--context-window', String(first.contextWindowTokens), '--speed', 'fast']);
  const { default: tool } = await import('../agent/tools/model_settings.ts');
  const choice = { provider: 'gateway', model: first.slug, reasoning: 'medium' };
  const result = await tool.execute(tool.inputSchema.parse({ operation: 'set', role: 'main', selection: choice }));
  assert.deepEqual(result.effective.main, { ...choice, modelContextWindowTokens: first.contextWindowTokens, speed: 'fast' });
  assert.deepEqual(show(home).effective.quick, result.effective.main);
  assert.deepEqual(show(home).effective.deep, result.effective.main);
  execFileSync(process.execPath, [...cli, '--speed', 'standard']);
  assert.equal(show(home).effective.main.speed, 'standard');
});

test('a plan review gives the private sign-in and account list actions before model selection', () => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-choose-plan-'));
  const result = JSON.parse(execFileSync(process.execPath, [join(appRoot, 'scripts/jobber.mjs'), 'setup',
    '--json', '--provider', 'chatgpt'], {
    env: { JOBBER_HOME: home, PATH: process.env.PATH }, encoding: 'utf8',
  }));
  assert.ok(result.missing.includes('model'));
  assert.match(result.notices.join(' '), /npm run models -- login/);
  assert.match(result.notices.join(' '), /secret-tool/);
  assert.match(result.notices.join(' '), /npm run models -- list --provider chatgpt/);
  assert.equal('OPENAI_API_KEY' in result.credentials, false);
});

test('a concurrent main edit survives Keep and a deep picker following main', async t => {
  const home = installation(t);
  const { modelPicker } = await import('../scripts/model-picker.mjs');
  for (const [role, change] of [['main', switched], ['deep', main]]) {
    const ui = await pickerInputs(t, role === 'main' ? [
      ['Model role', '\r'], ['Model provider', ' \r'], ['Reasoning', '\r'],
    ] : [['Model role', '\x1b[B\r'], ['Deep review selection', '\r']]);
    const pending = modelPicker(ui);
    execFileSync(process.execPath, [join(appRoot, 'scripts/jobber.mjs'), 'models', 'set', '--role', 'main',
      '--provider', change.provider, '--model', change.model, '--reasoning', change.reasoning], { env: process.env });
    await assert.rejects(pending, /changed.*picker/i);
    assert.deepEqual(show(home).effective.main, change);
  }
});

test('a main picker refuses a changed quick override before updating the reviewed settings', async t => {
  const home = installation(t);
  const { readModelSettings, updateModelSettings, updateSettings } = await import('../models/settings.mjs');
  const reviewed = readModelSettings();
  updateSettings(saved => ({ ...saved, models: { ...saved.models, quick: specialist } }));
  assert.throws(() => updateModelSettings('main', switched, reviewed), /changed while the picker/);
  assert.deepEqual(show(home).effective.main, reviewed.main);
  assert.deepEqual(show(home).effective.quick, specialist);
});

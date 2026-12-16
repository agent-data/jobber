import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { first, main, setupArgs, switched, specialist } from './model-catalog.mjs';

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

test('first setup asks for the connection and accepts an exact ID without credentials', async t => {
  const { setupChoice } = await import('../scripts/models.mjs');
  const key = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  t.after(() => { if (key !== undefined) process.env.OPENAI_API_KEY = key; });
  const ui = await pickerInputs(t, [
    ['Provider connection', '\x1b[B\r'], ['Model ID', '\r'],
    ['Exact model ID', main.model + '\r'], ['Reasoning', '\r'],
  ]);
  assert.deepEqual(await setupChoice([], undefined, ui), main, ui.transcript());
  assert.match(ui.transcript(), /OPENAI_API_KEY/);
});

test('first setup accepts no provider or model on Enter alone', async t => {
  const { setupChoice } = await import('../scripts/models.mjs');
  const ui = await pickerInputs(t, [['Provider connection', '\r']]);
  assert.equal(await setupChoice([], undefined, ui), null);
});

test('picker saves an exact model ID when provider discovery lacks credentials', async t => {
  const home = installation(t);
  const key = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  t.after(() => { if (key !== undefined) process.env.OPENAI_API_KEY = key; });
  const ui = await pickerInputs(t, [
    ['Model role', '\r'], ['Provider connection', '\r'], ['Model ID', 'Enter exact\r'],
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
    ['Model role', '\r'], ['Provider connection', '\r'], ['Model ID', 'Enter exact\r'],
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
    ['Model role', '\r'], ['Provider connection', '\r'], ['Model ID', '\r'],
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

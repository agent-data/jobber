import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { first, main, setupArgs, specialist, switched } from './model-catalog.mjs';

const appRoot = fileURLToPath(new URL('../', import.meta.url));
function run(home, args, root = appRoot) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(JOBBER_|HINDSIGHT_|OPENAI_|ANTHROPIC_|AI_GATEWAY_|AGENT_DATA_)/.test(key)));
  const result = spawnSync(process.execPath, [join(root, 'scripts/jobber.mjs'), ...args], {
    cwd: root, env: { ...env, JOBBER_HINDSIGHT_MODE: 'external', JOBBER_HOME: home, EVE_TELEMETRY_DISABLED: '1' }, encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return result.stdout;
}
const command = (home, ...args) => run(home, args);

test('public model control saves a shared choice while preserving quick review and memory', () => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-models-'));
  command(home, ...setupArgs);
  const before = JSON.parse(readFileSync(join(home, 'config.json'), 'utf8'));
  const environment = readFileSync(join(home, '.env'), 'utf8');
  const args = ['models', 'set', '--role', 'main', '--provider', switched.provider, '--model', switched.model, '--reasoning', switched.reasoning];
  const saved = JSON.parse(command(home, ...args));
  assert.equal(saved.status, 'saved');
  assert.equal(saved.applies, 'subsequent-turns');
  assert.deepEqual(saved.effective.main, switched);
  assert.deepEqual(saved.effective.quick, switched);
  assert.deepEqual(saved.effective.deep, saved.effective.main);
  const displayed = JSON.parse(command(home, 'models', 'show'));
  assert.deepEqual(displayed.effective, saved.effective);
  assert.equal(JSON.parse(command(home, ...args)).status, 'unchanged');
  const after = JSON.parse(readFileSync(join(home, 'config.json'), 'utf8'));
  assert.deepEqual(after.models.quick, before.models.quick);
  assert.deepEqual(after.hindsight, before.hindsight);
  assert.equal(readFileSync(join(home, '.env'), 'utf8'), environment);
});

test('changing main preserves a deliberate quick override until it is removed', () => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-quick-override-'));
  command(home, ...setupArgs);
  const path = join(home, 'config.json');
  const settings = JSON.parse(readFileSync(path));
  settings.models.quick = specialist;
  writeFileSync(path, JSON.stringify(settings));
  command(home, 'models', 'set', '--role', 'main', '--provider', switched.provider, '--model', switched.model, '--reasoning', switched.reasoning);
  const show = () => JSON.parse(command(home, 'models', 'show'));
  assert.deepEqual(show().effective.quick, specialist);
  const updated = JSON.parse(readFileSync(path));
  delete updated.models.quick;
  writeFileSync(path, JSON.stringify(updated));
  assert.deepEqual(show().effective.quick, switched);
});

test('scripted setup preserves deliberate reasoning and context on a repeated connection and model', () => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-setup-rerun-'));
  command(home, ...setupArgs, '--reasoning', 'low', '--context-window', String(first.contextWindowTokens));
  const saved = readFileSync(join(home, 'config.json'));
  command(home, ...setupArgs);
  assert.deepEqual(readFileSync(join(home, 'config.json')), saved);
});

test('reselecting a model ignores JSON member order while follow-main remains a saved change', () => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-model-order-'));
  command(home, ...setupArgs);
  const path = join(home, 'config.json');
  const saved = JSON.parse(readFileSync(path, 'utf8'));
  const selected = saved.models.main;
  // Reordering ordinary user JSON must not change its selection semantics.
  saved.models.main = { reasoning: selected.reasoning, model: selected.model, provider: selected.provider };
  saved.models.deep = { ...saved.models.main };
  writeFileSync(path, JSON.stringify(saved, null, 2) + '\n');
  const before = JSON.parse(command(home, 'models', 'show'));
  const configBytes = readFileSync(path);
  const environmentBytes = readFileSync(join(home, '.env'));
  for (const role of ['main', 'deep']) {
    const result = JSON.parse(command(home, 'models', 'set', '--role', role,
      '--provider', selected.provider, '--model', selected.model, '--reasoning', selected.reasoning));
    assert.equal(result.status, 'unchanged', role);
    assert.deepEqual(JSON.parse(command(home, 'models', 'show')), before);
    assert.deepEqual(readFileSync(path), configBytes);
    assert.deepEqual(readFileSync(join(home, '.env')), environmentBytes);
  }
  const following = JSON.parse(command(home, 'models', 'set', '--role', 'deep', '--follow-main'));
  assert.equal(following.status, 'saved');
  assert.deepEqual(following.effective, before.effective);
  assert.deepEqual(following.saved.deep, { followMain: true });
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), {
    ...saved, models: { ...saved.models, deep: { followMain: true } },
  });
  assert.deepEqual(readFileSync(join(home, '.env')), environmentBytes);
});

test('provider capacity cannot replace a catalog entry or an unreadable build', async () => {
  const project = mkdtempSync(join(tmpdir(), 'jobber-capacity-'));
  for (const entry of ['models', 'agent', 'node_modules'])
    symlinkSync(join(appRoot, entry), join(project, entry), 'dir');
  for (const entry of ['scripts/setup-commands.mjs', 'scripts/model-readiness.mjs'])
    cpSync(join(appRoot, entry), join(project, entry));
  const { withListedCapacity, modelReadiness } = await import(join(project, 'scripts/model-readiness.mjs'));
  const choice = { provider: 'gateway', model: first.slug, reasoning: 'provider-default' };
  const pick = () => withListedCapacity(choice, first.contextWindowTokens);
  assert.equal((await pick()).modelContextWindowTokens, first.contextWindowTokens);
  // An obstructed parent produces ENOTDIR. existsSync would mistake this
  // for a fresh project and silently override the catalog on a later save.
  const output = join(project, '.output');
  cpSync(join(appRoot, 'package.json'), output);
  assert.equal(await pick(), choice);
  const { modelSettingsReport, modelDefaults } = await import('../models/settings.mjs');
  const report = await modelReadiness(modelSettingsReport({ ...modelDefaults(), main }));
  assert.equal(report.main.status, 'unverified');
  renameSync(output, join(project, 'obstruction'));
  const metadata = join(project, '.output/.eve/compile/model-metadata.json');
  // A directory obstructs the real read. No invented catalog or resolution.
  mkdirSync(metadata, { recursive: true });
  assert.equal(await pick(), choice);
  rmdirSync(metadata);
  cpSync(process.env.JOBBER_TEST_MODEL_METADATA ?? join(appRoot, '.eve/compile/model-metadata.json'), metadata);
  assert.equal(await pick(), choice);
});

test('saved model changes leave the native build current while runtime changes still need a build', () => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-model-build-'));
  const project = join(home, 'project');
  for (const entry of ['agent', 'scripts', 'models', 'scheduling', 'notifications', 'patches', 'package.json', 'tsconfig.json']) cpSync(join(appRoot, entry), join(project, entry), { recursive: true });
  symlinkSync(join(appRoot, 'node_modules'), join(project, 'node_modules'), 'dir');
  mkdirSync(join(project, '.eve/cache'), { recursive: true });
  if (existsSync(join(appRoot, '.eve/cache/model-catalog.json'))) cpSync(join(appRoot, '.eve/cache/model-catalog.json'), join(project, '.eve/cache/model-catalog.json'));
  run(home, setupArgs, project);
  const review = () => JSON.parse(run(home, ['setup', '--json'], project)).modelReadiness;
  assert.equal(review().main.status, 'pending-build');
  run(home, ['build'], project);
  // Review a different choice against this build without replacing the saved model.
  const before = readFileSync(join(home, 'config.json'));
  const { modelReadiness } = JSON.parse(run(home, ['setup', '--json', '--provider', 'gateway',
    '--model', first.slug, '--context-window', String(first.contextWindowTokens)], project));
  assert.equal(modelReadiness.main.status, 'resolved');
  assert.equal(modelReadiness.main.windowSource, 'explicit');
  assert.equal(modelReadiness.main.contextWindowTokens, first.contextWindowTokens);
  assert.deepEqual(modelReadiness.deep, modelReadiness.main);
  assert.equal(modelReadiness.authorization, 'unverified');
  assert.equal(modelReadiness.inference, 'unverified');
  assert.deepEqual(readFileSync(join(home, 'config.json')), before);
  const report = () => JSON.parse(run(home, ['config'], project));
  assert.equal(report().pendingBuild, false);
  run(home, ['models', 'set', '--role', 'main', '--provider', switched.provider, '--model', switched.model, '--reasoning', switched.reasoning], project);
  assert.equal(report().pendingBuild, false, 'saved turn models must not be build settings');
  const built = JSON.parse(readFileSync(join(project, '.output/jobber-config.json')));
  assert.equal(built.models.main, undefined);
  assert.equal(built.models.deep, undefined);
  assert.equal(built.models.quick, undefined);
  const inspection = report().nativeModels;
  assert.deepEqual(inspection.built.main, { model: null });
  assert.deepEqual(inspection.built.deep, { mode: 'not-inspected' });
  assert.equal(inspection.builtEvidence.kind, 'eve-info');
  assert.ok(inspection.builtEvidence.subagents.includes('posting_reviewer'));
  assert.match(inspection.builtPolicy, /authored policy, not an observed model call/);
  const saved = JSON.parse(readFileSync(join(home, 'config.json')));
  saved.runtime.port = 0;
  writeFileSync(join(home, 'config.json'), JSON.stringify(saved));
  assert.equal(report().pendingBuild, true);
});

test('an explicit deep choice survives main changes until the user selects follow-main', () => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-model-override-'));
  command(home, ...setupArgs);
  command(home, 'models', 'set', '--role', 'deep', '--provider', 'openai', '--model', main.model, '--reasoning', 'medium');
  const saved = JSON.parse(command(home, 'models', 'set', '--role', 'main', '--provider', switched.provider, '--model', switched.model, '--reasoning', switched.reasoning));
  assert.deepEqual(saved.effective.deep, { provider: 'openai', model: main.model, reasoning: 'medium' });
  const following = JSON.parse(command(home, 'models', 'set', '--role', 'deep', '--follow-main'));
  assert.deepEqual(following.effective.deep, switched);
  assert.deepEqual(following.saved.deep, { followMain: true });
});

test('the direct command repairs a broken main selection without invoking a conversation', () => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-model-repair-'));
  command(home, ...setupArgs);
  const path = join(home, 'config.json');
  const saved = JSON.parse(readFileSync(path));
  saved.models.main.reasoning = 'unknown-effort';
  writeFileSync(path, JSON.stringify(saved));
  const result = JSON.parse(command(home, 'models', 'set', '--role', 'main', '--provider', switched.provider, '--model', switched.model, '--reasoning', switched.reasoning));
  assert.equal(result.status, 'saved');
  assert.equal(result.effective.main.reasoning, 'low');
});

test('a blank legacy override leaves quick review unavailable without breaking a main change or status', () => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-blank-quick-'));
  writeFileSync(join(home, '.env'), 'JOBBER_QUICK_MODEL=\n', { mode: 0o600 });
  command(home, ...setupArgs);
  const change = JSON.parse(command(home, 'models', 'set', '--role', 'main',
    '--provider', specialist.provider, '--model', specialist.model, '--reasoning', specialist.reasoning));
  assert.equal(change.status, 'saved');
  const status = JSON.parse(command(home, 'status'));
  assert.equal(status.modelReadiness.quick.status, 'blocked');
  assert.equal(status.modelReadiness.quick.next, status.modelSettings.quickIssue);
  for (const report of [change, JSON.parse(command(home, 'models', 'show')), status.modelSettings]) {
    assert.deepEqual(report.effective.main, specialist);
    assert.equal(report.effective.quick, null);
    assert.match(report.quickIssue, /JOBBER_QUICK_MODEL/);
  }
});

test('models set preserves omitted options only when repeating the same provider and ID', () => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-model-repeat-'));
  command(home, ...setupArgs, '--reasoning', 'low', '--context-window', String(first.contextWindowTokens));
  const before = readFileSync(join(home, 'config.json'));
  const set = choice => JSON.parse(command(home, 'models', 'set', '--role', 'main',
    '--provider', choice.provider, '--model', choice.model));
  assert.equal(set(main).status, 'unchanged');
  assert.deepEqual(readFileSync(join(home, 'config.json')), before);
  assert.deepEqual(set(specialist).effective.main, { ...specialist, reasoning: 'provider-default' });
});

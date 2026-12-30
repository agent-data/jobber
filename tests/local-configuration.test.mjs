import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { main, setupArgs } from './model-catalog.mjs';

const appRoot = fileURLToPath(new URL('../', import.meta.url));
function run(home, operation, overrides = {}, root = appRoot) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(JOBBER_|HINDSIGHT_|OPENAI_|ANTHROPIC_|AI_GATEWAY_|AGENT_DATA_)/.test(key)));
  return spawnSync(process.execPath, [join(root, 'scripts/jobber.mjs'), ...[operation].flat()], {
    cwd: root, env: { ...env, JOBBER_HINDSIGHT_MODE: 'external', JOBBER_HOME: home, EVE_TELEMETRY_DISABLED: '1', ...overrides }, encoding: 'utf8',
  });
}

test('agent setup can ask for a scoped list before choosing a model and recover without a key', () => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-discovery-'));
  const listed = run(home, ['models', 'list', '--provider', main.provider, '--search', main.model]);
  assert.notEqual(listed.status, 0);
  assert.match(listed.stderr, /OPENAI_API_KEY is missing.*enter an exact model ID/);
  assert.equal(existsSync(join(home, 'config.json')), false);
});

test('setup supplies accepted defaults and preserves saved settings and secrets on rerun', () => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-configuration-'));
  const first = run(home, setupArgs);
  assert.equal(first.status, 0, first.stderr);
  const preferenceFile = join(home, 'workspace', 'notification-preferences.md');
  assert.equal(readFileSync(preferenceFile, 'utf8'), readFileSync(join(appRoot, 'notifications/preferences-default.md'), 'utf8'));
  for (const guidance of ['Use the terminal for this project.\n', '']) {
    writeFileSync(preferenceFile, guidance);
    assert.equal(run(home, setupArgs).status, 0);
    assert.equal(readFileSync(preferenceFile, 'utf8'), guidance);
  }
  const configFile = join(home, 'config.json');
  const config = JSON.parse(readFileSync(configFile, 'utf8'));
  assert.deepEqual(config.models.main, main);
  assert.deepEqual(config.models.deep, { followMain: true });
  assert.equal(config.models.quick, undefined);
  assert.equal(config.hindsight.model, undefined);
  assert.equal(config.hindsight.embeddingsModel, 'BAAI/bge-small-en-v1.5');
  assert.equal(config.notifications.destination, null);
  assert.equal(config.notifications.recoveryCron, '*/5 * * * *');
  config.models.deep = { provider: 'openai', model: main.model, reasoning: 'low' };
  writeFileSync(configFile, `${JSON.stringify(config, null, 2)}\n`);
  writeFileSync(join(home, '.env'), '# Keep this user-owned comment.\n');
  const saved = readFileSync(configFile, 'utf8');
  assert.equal(run(home, setupArgs).status, 0);
  assert.equal(readFileSync(configFile, 'utf8'), saved);
  assert.equal(readFileSync(join(home, '.env'), 'utf8'), '# Keep this user-owned comment.\n');
  const displayed = run(home, 'config');
  assert.equal(displayed.status, 0, displayed.stderr);
  const report = JSON.parse(displayed.stdout);
  assert.equal(report.requested.models.deep.reasoning, 'low');
  assert.equal(report.credentials.OPENAI_API_KEY, false);
});

test('saved model choices take precedence over legacy environment selectors and reject invalid explicit reasoning', () => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-overrides-'));
  assert.equal(run(home, setupArgs).status, 0);
  const configFile = join(home, 'config.json');
  const config = JSON.parse(readFileSync(configFile, 'utf8'));
  config.models.deep = { provider: 'openai', model: main.model, reasoning: 'low' };
  writeFileSync(configFile, JSON.stringify(config));
  writeFileSync(join(home, '.env'), 'JOBBER_REVIEW_REASONING=high\n');
  const overridden = run(home, 'config', { JOBBER_REVIEW_REASONING: 'medium' });
  assert.equal(overridden.status, 0, overridden.stderr);
  const report = JSON.parse(overridden.stdout);
  assert.equal(report.requested.models.deep.reasoning, 'low');
  assert.ok(report.nativeModels.legacyEnvironmentIgnored.includes('JOBBER_REVIEW_REASONING'));
  config.models.deep.reasoning = 'unknown-effort';
  writeFileSync(configFile, JSON.stringify(config));
  const invalid = run(home, 'config');
  assert.notEqual(invalid.status, 0);
  assert.match(invalid.stderr, /models\.deep\.reasoning/i);
});

test('unknown saved setting paths fail before defaults and preserve user files', () => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-unknown-setting-'));
  assert.equal(run(home, setupArgs).status, 0);
  const configFile = join(home, 'config.json');
  const envFile = join(home, '.env');
  const config = JSON.parse(readFileSync(configFile, 'utf8'));
  config.models.deep = { provider: 'openai', model: main.model, reasonning: 'high' };
  delete config.models.deep.reasoning;
  const saved = JSON.stringify(config, null, 2) + '\n';
  writeFileSync(configFile, saved);
  // Native provider/service settings remain open-ended in the separate environment file.
  const environment = 'OPENAI_BASE_URL=https://api.openai.com/v1\nHINDSIGHT_API_LOG_LEVEL=warning\n';
  writeFileSync(envFile, environment);
  for (const operation of ['config', setupArgs, 'build']) {
    const result = run(home, operation);
    assert.notEqual(result.status, 0, operation + ' silently accepted an unknown setting');
    assert.ok(result.stderr.includes(configFile), 'The diagnostic must identify the user file');
    assert.match(result.stderr, /models\.deep\.reasonning.*(?:unrecognized|unknown|not supported)/i);
    assert.match(result.stderr, /(?:correct|supported).*reasoning/i);
    assert.ok(!result.stderr.includes('high'), 'The diagnostic must not echo the supplied value');
    assert.equal(result.stdout, '', 'Do not report resolved defaults for invalid explicit settings');
    assert.equal(readFileSync(configFile, 'utf8'), saved);
    assert.equal(readFileSync(envFile, 'utf8'), environment);
  }
  config.models.deep.reasoning = config.models.deep.reasonning;
  delete config.models.deep.reasonning;
  writeFileSync(configFile, JSON.stringify(config, null, 2) + '\n');
  const corrected = run(home, 'config');
  assert.equal(corrected.status, 0, corrected.stderr);
  assert.equal(JSON.parse(corrected.stdout).requested.models.deep.reasoning, 'high');
  assert.equal(readFileSync(envFile, 'utf8'), environment);
});

test('custom direct connections skip public discovery and still accept exact IDs', () => {
  for (const provider of ['openai', 'anthropic']) {
    const home = mkdtempSync(join(tmpdir(), 'jobber-custom-'));
    const name = provider.toUpperCase() + '_BASE_URL';
    const endpoint = 'https://ai-gateway.vercel.sh/v1';
    const env = { [name]: endpoint };
    const listed = run(home, ['models', 'list', '--provider', provider], env);
    assert.notEqual(listed.status, 0);
    assert.ok(listed.stderr.includes(name));
    assert.match(listed.stderr, /exact model ID/);
    assert.ok(!listed.stderr.includes(endpoint));
    if (provider === main.provider) assert.equal(run(home, setupArgs, env).status, 0);
  }
});

test('launch isolates the ChatGPT base while keeping direct discovery and memory on their selected routes', () => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-plan-'));
  const checkout = mkdtempSync(join(tmpdir(), 'jobber-model-project-'));
  const local = 'http://localhost:11434';
  writeFileSync(join(checkout, '.env.local'), 'OPENAI_BASE_URL=http://localhost:11434/v1\n');
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { defaults, eveEnvironment } from './scripts/settings.mjs';
    import { generationEnvironment } from './scripts/managed-memory.mjs';
    import { spawnSync } from 'node:child_process';
    import assert from 'node:assert/strict';
    const local = process.argv[1];
    assert.equal(generationEnvironment({ provider: 'openai' }).OPENAI_BASE_URL, undefined);
    assert.equal(eveEnvironment(defaults().hindsight).OPENAI_BASE_URL, 'https://api.openai.com/v1');
    const server = spawnSync(process.execPath, ['--input-type=module', '-e', \`
      import assert from 'node:assert/strict';
      import { loadDevelopmentEnvironmentFiles } from './node_modules/eve/dist/src/internal/development-environment.js';
      await loadDevelopmentEnvironmentFiles(process.argv[1]);
      const { listModels } = await import('./models/discovery.mjs');
      assert.equal(process.env.OPENAI_BASE_URL, 'https://api.openai.com/v1');
      assert.match((await listModels('openai')).next, /Custom OPENAI_BASE_URL/);
    \`, process.argv[2]], { env: eveEnvironment(defaults().hindsight), encoding: 'utf8' });
    assert.equal(server.status, 0, server.stderr);
  `, local, checkout], { cwd: appRoot, env: { JOBBER_HOME: home, OPENAI_BASE_URL: local }, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
});

test('a project override cannot supply a private API key while Jobber pins the public base for ChatGPT', () => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-no-openai-key-'));
  const launch = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { defaults, eveEnvironment } from './scripts/settings.mjs';
    const env = eveEnvironment(defaults().hindsight);
    console.log(JSON.stringify([env.OPENAI_BASE_URL, env.OPENAI_API_KEY === '']));
  `], { cwd: appRoot, env: { JOBBER_HOME: home }, encoding: 'utf8' });
  assert.equal(launch.status, 0, launch.stderr);
  assert.deepEqual(JSON.parse(launch.stdout), ['https://api.openai.com/v1', true]);
});

test('model usage errors do not repeat private input', () => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-model-usage-'));
  const listed = run(home, ['models', 'list', '--provider', 'openai', 'private-input']);
  assert.equal(listed.status, 1);
  assert.doesNotMatch(listed.stderr + listed.stdout, /private-input|file:\/\//);
  assert.match(listed.stderr, /option|models list/i);
  assert.equal(existsSync(join(home, 'config.json')), false);
});

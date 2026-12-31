import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { first, main, setupArgs, specialist } from './model-catalog.mjs';

const python = process.env.JOBBER_HINDSIGHT_PYTHON;
assert.ok(python, 'Point JOBBER_HINDSIGHT_PYTHON at an installed Hindsight environment.');
function installation() {
  const home = mkdtempSync(join(tmpdir(), 'memory-setup-'));
  const config = join(home, 'config.json');
  const env = { PATH: process.env.PATH, HOME: home, JOBBER_HOME: home,
    JOBBER_HINDSIGHT_PYTHON: python, EVE_TELEMETRY_DISABLED: '1' };
  return { home, config, saved: () => JSON.parse(readFileSync(config)),
    run: (args, overrides) => spawnSync(process.execPath, ['scripts/jobber.mjs', ...args],
      { encoding: 'utf8', env: { ...env, ...overrides } }) };
}

// The installed distribution's own provider table is independent of Jobber setup.
function installedDefault(provider) {
  return execFileSync(python, ['-I', '-B', '-c',
    'import sys; from hindsight_api.config import PROVIDER_DEFAULT_MODELS; print(PROVIDER_DEFAULT_MODELS[sys.argv[1]])', provider],
    { encoding: 'utf8', env: { PATH: process.env.PATH } }).trim();
}

test('managed setup saves and displays the installed provider default without credentials', () => {
  const { run, saved } = installation();
  const result = run(setupArgs);
  assert.equal(result.status, 0, result.stderr);
  const { hindsight } = saved();
  assert.equal(hindsight.provider, main.provider);
  assert.equal(hindsight.model, installedDefault(main.provider));
  assert.equal(hindsight.reasoning, undefined);
  assert.ok(result.stdout.includes(hindsight.provider + ' / ' + hindsight.model), result.stdout);
  assert.match(result.stdout, /OPENAI_API_KEY/);
});

test('a failed managed setup preserves both the existing main and the operator’s external mode', () => {
  const { config, run } = installation();
  const external = run(setupArgs, { JOBBER_HINDSIGHT_MODE: 'external', JOBBER_HINDSIGHT_PYTHON: undefined });
  assert.equal(external.status, 0, external.stderr);
  assert.match(external.stdout, /External Hindsight/);
  const before = readFileSync(config);
  const changed = run(['setup', '--provider', specialist.provider, '--model', specialist.model],
    { JOBBER_HINDSIGHT_MODE: 'managed', JOBBER_HINDSIGHT_PYTHON: undefined });
  assert.notEqual(changed.status, 0);
  assert.match(changed.stderr, /JOBBER_HINDSIGHT_PYTHON.*external/);
  assert.ok(readFileSync(config).equals(before), 'Failed setup must preserve settings.');
});

test('a provider override cannot reuse another provider’s saved model or reasoning', () => {
  const { run, saved } = installation();
  assert.equal(run(setupArgs).status, 0);
  const settings = saved();
  const override = { HINDSIGHT_API_LLM_PROVIDER: specialist.provider };
  const mismatch = run(setupArgs, override);
  assert.notEqual(mismatch.status, 0);
  assert.match(mismatch.stderr, /HINDSIGHT_API_LLM_MODEL/);
  const complete = { ...override, HINDSIGHT_API_LLM_MODEL: specialist.model, HINDSIGHT_API_LLM_REASONING_EFFORT: specialist.reasoning };
  const rerun = run(setupArgs, complete);
  assert.equal(rerun.status, 0, rerun.stderr);
  assert.ok(rerun.stdout.includes(specialist.provider + ' / ' + specialist.model));
  assert.equal(JSON.parse(run(['config'], complete).stdout).requested.hindsight.reasoning, specialist.reasoning);
  assert.deepEqual(saved(), settings);
});

test('Google and OpenRouter setup use installed defaults and request one shared key', () => {
  for (const [provider, model, memory, key] of [
    ['google', 'gemini-2.5-flash-lite', 'gemini', 'GOOGLE_GENERATIVE_AI_API_KEY'],
    ['openrouter', 'google/gemini-2.5-flash-lite', 'openrouter', 'OPENROUTER_API_KEY'],
  ]) {
    const { run } = installation();
    const result = run(['setup', '--json', '--provider', provider, '--model', model]);
    const view = JSON.parse(result.stdout);
    assert.equal(view.memory?.provider, memory, result.stdout);
    assert.equal(view.memory.model, installedDefault(memory));
    assert.equal(view.memory.credential, key);
    assert.deepEqual(view.missing, [key, 'AGENT_DATA_API_KEY']);
  }
});

test('the memory picker and native Hindsight use the same absolute, relative and tilde grant paths', () => {
  const { home } = installation();
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import { execFileSync } from 'node:child_process';
    import { join } from 'node:path';
    import { mkdirSync } from 'node:fs';
    import { memoryGrantOptions } from './scripts/setup-memory.mjs';
    const root = process.env.JOBBER_HOME;
    const owner = process.env.HOME;
    for (const saved of [false, true]) {
      if (saved) mkdirSync(root);
      for (const [configured, expected] of [[join(owner, 'absolute'), join(owner, 'absolute')],
          ['relative', join(root, 'relative')], ['~/profile', join(owner, 'profile')]]) {
        process.env.HINDSIGHT_API_LLM_CHATGPT_HOME = configured;
        const actual = execFileSync(process.env.JOBBER_HINDSIGHT_PYTHON, ['-I', '-B', '-c',
          'from hindsight_api.engine.providers.chatgpt_auth import default_home; print(default_home().resolve())'],
          { ...memoryGrantOptions(), encoding: 'utf8' });
        assert.equal(actual.trim(), expected);
      }
    }
  `], { env: { PATH: process.env.PATH, HOME: home, JOBBER_HOME: join(home, 'private'), JOBBER_HINDSIGHT_PYTHON: python } });
  assert.equal(result.status, 0, result.stderr.toString());
});

test('Hindsight ChatGPT discovery cannot substitute Eve credentials or a public model list for a missing grant', async () => {
  const { home } = installation();
  const { memoryPlanModels } = await import('../scripts/setup-memory.mjs');
  // Override only the native grant home, never the user's own account.
  const old = process.env.HINDSIGHT_API_LLM_CHATGPT_HOME;
  try {
    process.env.HINDSIGHT_API_LLM_CHATGPT_HOME = join(home, 'absent');
    await assert.rejects(memoryPlanModels(python), /Sign in to Hindsight separately/);
    assert.equal(existsSync(join(home, 'absent')), false);
  } finally {
    if (old === undefined) delete process.env.HINDSIGHT_API_LLM_CHATGPT_HOME;
    else process.env.HINDSIGHT_API_LLM_CHATGPT_HOME = old;
  }
});

test('Gateway memory pairs only the Gateway key and explicit model with Vercel in the child', () => {
  const { run } = installation();
  const args = ['setup', '--json', '--provider', 'gateway', '--model', first.slug, '--memory-model', first.slug];
  const result = run(args);
  const review = JSON.parse(result.stdout);
  assert.equal(review.memory.credential, 'AI_GATEWAY_API_KEY');
  assert.equal(review.memory.model, first.slug);
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import { generationEnvironment } from './scripts/managed-memory.mjs';
    const env = generationEnvironment({ provider: 'gateway', model: process.argv[1] });
    assert.equal(env.HINDSIGHT_API_LLM_PROVIDER, 'openai');
    assert.equal(env.HINDSIGHT_API_LLM_BASE_URL, 'https://ai-gateway.vercel.sh/v1');
    assert.equal(env.HINDSIGHT_API_LLM_MODEL, process.argv[1]);
    assert.ok(env.HINDSIGHT_API_LLM_API_KEY === process.env.AI_GATEWAY_API_KEY);
    assert.equal(env.OPENAI_BASE_URL, undefined);
    assert.equal(env.AGENT_DATA_API_KEY, undefined);
  `, first.slug], { env: { PATH: process.env.PATH, AI_GATEWAY_API_KEY: randomBytes(32).toString('hex'),
    AGENT_DATA_API_KEY: randomBytes(32).toString('hex'), OPENAI_BASE_URL: 'http://localhost:11434/v1' } });
  assert.equal(child.status, 0, child.stderr.toString());
});

test('managed provider URLs account for Python SDK behavior and independently keyed operations', () => {
  const { run } = installation();
  const key = randomBytes(32).toString('hex');
  const gateway = ['setup', '--json', '--provider', 'gateway', '--model', first.slug, '--memory-model', first.slug];
  const own = { HINDSIGHT_API_RETAIN_LLM_PROVIDER: 'openai', HINDSIGHT_API_RETAIN_LLM_API_KEY: key };
  const missing = run(gateway, own);
  assert.notEqual(missing.status, 0);
  assert.match(missing.stdout + missing.stderr, /HINDSIGHT_API_RETAIN_LLM_BASE_URL/);
  assert.equal(run(gateway, { ...own, HINDSIGHT_API_RETAIN_LLM_BASE_URL: 'https://api.openai.com/v1' }).status, 0);
  for (const slot of ['RETAIN_LLM', 'LLM_1']) {
    const name = 'HINDSIGHT_API_' + slot + '_';
    const other = run([...setupArgs, '--json'], { [name + 'PROVIDER']: 'gemini', [name + 'API_KEY']: key,
      [name + 'BASE_URL']: 'http://127.0.0.1:1/v1', HINDSIGHT_API_LLM_STRATEGY: '{"mode":"failover"}' });
    assert.notEqual(other.status, 0);
    assert.ok((other.stdout + other.stderr).includes(name + 'BASE_URL'));
  }
});

test('a Google memory key cannot be sent to Gemini when an unrelated server is configured', () => {
  const { run } = installation();
  const result = run(['setup', '--json', '--provider', 'google', '--model', 'gemini-2.5-flash-lite'], {
    HINDSIGHT_API_LLM_BASE_URL: 'http://localhost:11434/v1',
    HINDSIGHT_API_LLM_API_KEY: randomBytes(32).toString('hex'),
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stdout + result.stderr, /Gemini.*HINDSIGHT_API_LLM_BASE_URL/);
});

test('a side-specific OpenAI embedding address cannot inherit the main embedding credential', () => {
  const { run } = installation();
  const source = { HINDSIGHT_API_EMBEDDINGS_PROVIDER: 'openai',
    HINDSIGHT_API_EMBEDDINGS_OPENAI_API_KEY: randomBytes(32).toString('hex') };
  const names = ['QUERY', 'PASSAGE', 'KB_TEXT'].map(side => 'HINDSIGHT_API_' + side + '_EMBEDDINGS_OPENAI_');
  for (const name of names) source[name + 'BASE_URL'] = 'http://127.0.0.1:1/v1';
  const blocked = JSON.parse(run([...setupArgs, '--json'], source).stdout);
  for (const name of names) {
    assert.ok(blocked.missing.includes(name + 'API_KEY'), name);
    source[name + 'API_KEY'] = randomBytes(32).toString('hex');
  }
  const fixed = JSON.parse(run([...setupArgs, '--json'], source).stdout);
  for (const name of names) {
    assert.ok(!fixed.missing.includes(name + 'API_KEY'));
    assert.ok(fixed.endpoints.includes(name + 'BASE_URL'));
  }
});

test('Knowledge Bank Gemini uses its own key, a matching Gemini key or Vertex authorization', () => {
  const { run } = installation();
  const key = 'HINDSIGHT_API_KB_EMBEDDINGS_API_KEY';
  const source = { HINDSIGHT_API_KB_EMBEDDINGS_PROVIDER: 'gemini',
    HINDSIGHT_API_KB_TEXT_EMBEDDINGS_PROVIDER: 'openai', ANTHROPIC_API_KEY: randomBytes(32).toString('hex') };
  const inspect = (env = {}, route = specialist) => JSON.parse(run(['setup', '--json', '--provider', route.provider, '--model', route.model],
    { ...source, ...env }).stdout).missing;
  const blocked = inspect();
  assert.ok(blocked.includes(key));
  assert.ok(!blocked.includes('HINDSIGHT_API_KB_TEXT_EMBEDDINGS_OPENAI_API_KEY'));
  for (const name of [key, 'HINDSIGHT_API_EMBEDDINGS_GEMINI_API_KEY'])
    assert.ok(!inspect({ [name]: randomBytes(32).toString('hex') }).includes(key));
  assert.ok(!inspect({ HINDSIGHT_API_KB_EMBEDDINGS_PROVIDER: 'vertex' }).includes(key));
  assert.ok(!inspect({ GOOGLE_GENERATIVE_AI_API_KEY: randomBytes(32).toString('hex') },
    { provider: 'google', model: 'gemini-2.5-flash-lite' }).includes(key));
});

test('mixed-case native providers retain their spelling and enforce the same effective retrieval addresses', () => {
  const { run } = installation();
  const embedding = 'HINDSIGHT_API_EMBEDDINGS_OPENAI_BASE_URL';
  const reranker = 'HINDSIGHT_API_RERANKER_OPENROUTER_BASE_URL';
  const urls = { [embedding]: 'http://127.0.0.1:1/v1', [reranker]: 'http://127.0.0.1:1/rerank' };
  const args = ['setup', '--provider', specialist.provider, '--model', specialist.model];
  for (const [embeddingsProvider, rerankerProvider] of [['OpenAI', 'OpenRouter'], ['openai', 'openrouter']]) {
    const source = { ...urls, HINDSIGHT_API_EMBEDDINGS_PROVIDER: embeddingsProvider, HINDSIGHT_API_RERANKER_PROVIDER: rerankerProvider };
    const review = JSON.parse(run([...args, '--json'], source).stdout);
    assert.ok(review.missing.includes('HINDSIGHT_API_RERANKER_OPENROUTER_API_KEY'));
    assert.ok(review.missing.includes('HINDSIGHT_API_EMBEDDINGS_OPENAI_API_KEY'));
    assert.ok(review.endpoints.includes(embedding) && review.endpoints.includes(reranker));
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
      import assert from 'node:assert/strict';
      import { generationRoute, generationEnvironment } from './scripts/managed-memory.mjs';
      const settings = { provider: 'anthropic', embeddingsProvider: process.env.HINDSIGHT_API_EMBEDDINGS_PROVIDER,
        rerankerProvider: process.env.HINDSIGHT_API_RERANKER_PROVIDER };
      const effective = generationEnvironment(settings);
      assert.equal(effective.HINDSIGHT_API_EMBEDDINGS_PROVIDER, settings.embeddingsProvider);
      assert.equal(effective.HINDSIGHT_API_RERANKER_PROVIDER, settings.rerankerProvider);
      const digest = () => generationRoute(settings.provider, new Set(Object.keys(process.env)), settings).digest;
      const before = digest();
      delete process.env.HINDSIGHT_API_EMBEDDINGS_OPENAI_BASE_URL;
      assert.ok(before && digest() && digest() !== before);
    `], { env: { PATH: process.env.PATH, ...source } });
    assert.equal(child.status, 0, child.stderr.toString());
  }
});

test('nonlocal retrieval cannot inherit a different provider’s generation key', () => {
  for (const [role, target, credential] of [['EMBEDDINGS', 'openai', 'OPENAI'], ['EMBEDDINGS', 'google', 'GEMINI'],
    ['EMBEDDINGS', 'openrouter', 'OPENROUTER'], ['RERANKER', 'openrouter', 'OPENROUTER']]) {
    const { run } = installation();
    const args = ['setup', '--json', '--provider', specialist.provider, '--model', specialist.model];
    const source = { ['HINDSIGHT_API_' + role + '_PROVIDER']: target, ANTHROPIC_API_KEY: randomBytes(32).toString('hex') };
    const key = 'HINDSIGHT_API_' + role + '_' + credential + '_API_KEY';
    const needs = JSON.parse(run(args, source).stdout);
    assert.ok(needs.missing.includes(key), key);
    const fixed = JSON.parse(run(args, { ...source, [key]: randomBytes(32).toString('hex') }).stdout);
    assert.ok(!fixed.missing.includes(key));
  }
});

test('Gateway requires a resolved model and preserves an explicit independent provider', () => {
  const { config, run, saved } = installation();
  const args = ['setup', '--provider', 'gateway', '--model', first.slug];
  const failed = run(args);
  assert.notEqual(failed.status, 0);
  assert.match(failed.stderr, /gateway.*HINDSIGHT_API_LLM_PROVIDER.*external/);
  assert.equal(existsSync(config), false);
  const selected = run(args, { HINDSIGHT_API_LLM_PROVIDER: specialist.provider });
  assert.equal(selected.status, 0, selected.stderr);
  const { hindsight } = saved();
  assert.equal(hindsight.provider, specialist.provider);
  assert.equal(hindsight.model, installedDefault(specialist.provider));
});

test('Anthropic setup reports its own missing credential and preserves the memory pair across a main switch', () => {
  const { run, saved } = installation();
  const result = run(['setup', '--provider', specialist.provider, '--model', specialist.model]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /ANTHROPIC_API_KEY/);
  assert.doesNotMatch(result.stdout, /OPENAI_API_KEY/);
  const { hindsight } = saved();
  assert.equal(hindsight.model, installedDefault(specialist.provider));
  const rerun = run(setupArgs);
  assert.equal(rerun.status, 0, rerun.stderr);
  assert.deepEqual(saved().models.main, main);
  assert.deepEqual(saved().hindsight, hindsight);
});

test('ChatGPT setup explains separate plan consent without asking for an API key', () => {
  const { run, saved } = installation();
  const model = installedDefault('chatgpt');
  const result = run(['setup', '--provider', 'chatgpt', '--model', model]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(saved().hindsight.provider, 'chatgpt');
  assert.equal(saved().hindsight.model, model);
  assert.match(result.stdout, /ChatGPT sign-in and plan permission.*npm run setup -- --memory-login/);
  assert.doesNotMatch(result.stdout, /API_KEY/);
});

test('custom endpoints and per-operation overrides explain their separate credentials and model choices', () => {
  const { run } = installation();
  const result = run(setupArgs, { HINDSIGHT_API_LLM_BASE_URL: 'https://ai-gateway.vercel.sh/v1',
    HINDSIGHT_API_RETAIN_LLM_PROVIDER: specialist.provider });
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stdout, /OPENAI_API_KEY/);
  assert.match(result.stdout, /HINDSIGHT_API_LLM_API_KEY/);
  assert.match(result.stdout, /HINDSIGHT_API_RETAIN_LLM_API_KEY/);
  assert.match(result.stdout, /HINDSIGHT_API_RETAIN_LLM_BASE_URL/);
  assert.ok(result.stdout.includes(specialist.provider + ' / ' + installedDefault(specialist.provider)));
});

test('a saved memory model without a provider requires explicit confirmation before changing main', () => {
  const { run, config, saved } = installation();
  assert.equal(run(setupArgs).status, 0);
  const prior = saved();
  delete prior.hindsight.provider;
  writeFileSync(config, JSON.stringify(prior));
  const args = ['setup', '--provider', specialist.provider, '--model', specialist.model];
  const ambiguous = run(args);
  assert.notEqual(ambiguous.status, 0);
  assert.match(ambiguous.stderr, /hindsight.provider/);
  assert.deepEqual(saved(), prior);
  const confirmed = run(args, { HINDSIGHT_API_LLM_PROVIDER: main.provider });
  assert.equal(confirmed.status, 0, confirmed.stderr);
  assert.equal(saved().hindsight.provider, main.provider);
  assert.equal(saved().hindsight.model, prior.hindsight.model);
});

test('a process provider change cannot reuse a previous endpoint from the private environment file', () => {
  const { run, home, saved } = installation();
  assert.equal(run(setupArgs).status, 0);
  const before = saved();
  writeFileSync(join(home, '.env'), 'HINDSIGHT_API_LLM_BASE_URL=https://api.openai.com/v1\n');
  const changed = run(setupArgs, { HINDSIGHT_API_LLM_PROVIDER: specialist.provider, HINDSIGHT_API_LLM_MODEL: specialist.model });
  assert.notEqual(changed.status, 0);
  assert.match(changed.stderr, /HINDSIGHT_API_LLM_BASE_URL/);
  assert.deepEqual(saved(), before);
});

test('a key-optional retain provider must not receive a required global credential', () => {
  const { run } = installation();
  const result = run(setupArgs, { HINDSIGHT_API_RETAIN_LLM_PROVIDER: 'ollama' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /HINDSIGHT_API_RETAIN_LLM_API_KEY/);
});

test('repeating the provider for refresh or vision can reset its parent’s custom endpoint', () => {
  const { run } = installation();
  const result = run(setupArgs, {
    HINDSIGHT_API_LLM_BASE_URL: 'https://ai-gateway.vercel.sh/v1',
    HINDSIGHT_API_MENTAL_MODEL_REFRESH_LLM_PROVIDER: main.provider,
    HINDSIGHT_API_VLM_PROVIDER: main.provider,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /HINDSIGHT_API_MENTAL_MODEL_REFRESH_LLM_API_KEY/);
  assert.match(result.stdout, /HINDSIGHT_API_VLM_API_KEY/);
});

test('two optional-key providers can remain keyless with distinct endpoints', () => {
  const { run } = installation();
  const result = run(setupArgs, {
    HINDSIGHT_API_LLM_PROVIDER: 'ollama',
    HINDSIGHT_API_RETAIN_LLM_PROVIDER: 'lmstudio',
    HINDSIGHT_API_RETAIN_LLM_BASE_URL: 'http://localhost:1234/v1',
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /retain: lmstudio/);
  assert.doesNotMatch(result.stdout, /HINDSIGHT_API_RETAIN_LLM_API_KEY/);
});

test('a shell endpoint cannot reuse a private file credential even on first setup or the same provider', () => {
  const { config, home, run } = installation();
  const secret = randomBytes(32).toString('hex');
  const endpoint = 'https://ai-gateway.vercel.sh/v1';
  const file = join(home, '.env');
  for (const prefix of ['HINDSIGHT_API_LLM_', 'HINDSIGHT_API_RETAIN_LLM_']) {
    const key = prefix + 'API_KEY';
    const base = prefix + 'BASE_URL';
    writeFileSync(file, key + '=' + secret + '\n', { mode: 0o600 });
    const conflict = run(setupArgs, { [base]: endpoint });
    assert.notEqual(conflict.status, 0);
    assert.ok(conflict.stderr.includes(key) && conflict.stderr.includes(base));
    assert.ok(!conflict.stderr.includes(secret) && !conflict.stderr.includes(endpoint));
    assert.equal(existsSync(config), false);
  }
  writeFileSync(file, 'HINDSIGHT_API_LLM_BASE_URL=' + endpoint + '\n');
  const split = run(setupArgs, { HINDSIGHT_API_LLM_API_KEY: secret });
  assert.notEqual(split.status, 0);
  assert.equal(existsSync(config), false);
  writeFileSync(file, 'HINDSIGHT_API_LLM_API_KEY=' + secret + '\n');
  assert.equal(run(setupArgs).status, 0);
  const before = readFileSync(config);
  assert.notEqual(run(setupArgs, { HINDSIGHT_API_LLM_BASE_URL: endpoint }).status, 0);
  assert.deepEqual(readFileSync(config), before);
});

test('an explicit public memory URL cannot borrow a custom SDK connection’s key', () => {
  const { run } = installation();
  const result = run(setupArgs, {
    HINDSIGHT_API_LLM_BASE_URL: 'https://api.openai.com/v1',
    OPENAI_BASE_URL: 'https://ai-gateway.vercel.sh/v1',
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /HINDSIGHT_API_LLM_API_KEY/);
  assert.doesNotMatch(result.stdout, /OPENAI_API_KEY/);
});

test('a dedicated operation key cannot follow its parent’s shell endpoint', () => {
  const { config, home, run } = installation();
  writeFileSync(join(home, '.env'), 'HINDSIGHT_API_RETAIN_LLM_API_KEY=' + randomBytes(32).toString('hex') + '\n', { mode: 0o600 });
  const result = run(setupArgs, { HINDSIGHT_API_LLM_BASE_URL: 'https://ai-gateway.vercel.sh/v1' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /HINDSIGHT_API_LLM_BASE_URL.*HINDSIGHT_API_RETAIN_LLM_API_KEY/);
  assert.equal(existsSync(config), false);
});

test('ChatGPT operation and chain members use Hindsight sign-in without borrowing a parent key', () => {
  const { run, config } = installation();
  for (const override of ['HINDSIGHT_API_RETAIN_LLM_PROVIDER', 'HINDSIGHT_API_LLM_1_PROVIDER']) {
    const result = run([...setupArgs, '--json', '--channel', 'terminal'], {
      [override]: 'chatgpt', HINDSIGHT_API_LLM_STRATEGY: '{"mode":"failover"}',
    });
    assert.equal(result.status, 0, result.stderr);
    const { memory, missing } = JSON.parse(result.stdout);
    assert.deepEqual(missing, ['OPENAI_API_KEY', 'AGENT_DATA_API_KEY']);
    assert.equal(memory.provider, main.provider);
    assert.ok(memory.message.includes('chatgpt / ' + installedDefault('chatgpt')));
    assert.match(memory.message, /npm run setup -- --memory-login/);
    assert.equal(existsSync(config), false);
  }
});

test('a saved ChatGPT generator resumes private authorization without building or rewriting choices', () => {
  const { run, home, config } = installation();
  // Local form input for preparation only. No provider is contacted.
  const env = { AGENT_DATA_API_KEY: 'local text', HINDSIGHT_API_LLM_CHATGPT_HOME: 'private-grant' };
  const setup = (...args) => {
    const response = run(['setup', '--json', ...args], env);
    assert.equal(response.status, 0, response.stderr);
    assert.doesNotMatch(response.stdout + response.stderr, /private-grant|credentials\.json|client id|local text/i);
    return JSON.parse(response.stdout);
  };
  const saved = setup('--provider', 'chatgpt', '--model', installedDefault('chatgpt'), '--channel', 'terminal', '--apply');
  assert.equal(saved.status, 'needs-memory-login');
  assert.deepEqual(saved.completed, ['settings']);
  assert.match(saved.next, /npm run models -- login.*npm run setup -- --memory-login$/s);
  const before = readFileSync(config);
  const review = setup();
  assert.equal(review.memory.model, installedDefault('chatgpt'));
  assert.match(review.next, /--memory-login/);
  const retry = setup('--start');
  assert.equal(retry.status, 'needs-memory-login');
  assert.deepEqual(retry.completed, []);
  assert.match(retry.next, /npm run setup -- --memory-login$/);
  assert.equal(existsSync(join(home, 'private-grant')), false);
  assert.equal(existsSync(join(home, 'runtime.json')), false);
  assert.deepEqual(readFileSync(config), before);
});

test('a signed-out ChatGPT member leaves explicit Hindsight failover available with a warning', () => {
  const { run } = installation();
  for (const [provider, other] of [['chatgpt', 'ollama'], ['ollama', 'chatgpt']]) {
    const result = run(['setup', '--json', '--provider', 'chatgpt', '--model', installedDefault('chatgpt'),
      '--channel', 'terminal', '--memory-provider', provider, '--apply'], {
      AGENT_DATA_API_KEY: 'local text', HINDSIGHT_API_LLM_1_PROVIDER: other,
      HINDSIGHT_API_LLM_STRATEGY: '{"mode":"failover"}',
    });
    assert.equal(result.status, 0, result.stderr);
    const review = JSON.parse(result.stdout);
    assert.equal(review.status, 'prepared');
    assert.equal(review.memory.authorization.signedIn, false);
    assert.match(review.memory.message, /failover/);
    assert.match(review.notices.join(' '), /Hindsight.*charge.*--memory-login/s);
    assert.match(review.next, /--start/);
  }
});

test('only active indexed routes need the ChatGPT grant', () => {
  const { run } = installation();
  // Hindsight's metadata example routes sensitive items to the first member.
  // https://hindsight.ai/oss/developer/configuration#metadata-routing
  const routes = [{ key: 'classification', value: 'sensitive', member: 1 }];
  for (const [provider, other] of [['ollama', 'chatgpt'], ['chatgpt', 'ollama']]) {
    const result = run([...setupArgs, '--json', '--channel', 'terminal'], {
      HINDSIGHT_API_LLM_1_PROVIDER: provider, HINDSIGHT_API_LLM_2_PROVIDER: other,
      HINDSIGHT_API_LLM_STRATEGY: JSON.stringify({ mode: 'metadata', routes }),
    });
    assert.equal(result.status, 0, result.stderr);
    const { memory } = JSON.parse(result.stdout);
    assert.equal(memory.chatgpt, provider === 'chatgpt');
    assert.equal(memory.chatgptRequired, provider === 'chatgpt');
  }
});

test('a saved managed shared or dedicated connection survives conflicting shell inputs', () => {
  const { home, run, saved } = installation();
  assert.equal(run(setupArgs).status, 0);
  const key = randomBytes(16).toString('hex');
  const overrides = { HINDSIGHT_API_LLM_PROVIDER: specialist.provider, HINDSIGHT_API_LLM_MODEL: specialist.model,
    HINDSIGHT_API_LLM_API_KEY: randomBytes(16).toString('hex'), HINDSIGHT_API_LLM_BASE_URL: 'http://127.0.0.1:1' };
  for (const name of ['OPENAI_API_KEY', 'HINDSIGHT_API_LLM_API_KEY']) {
    const base = name === 'OPENAI_API_KEY' ? 'HINDSIGHT_API_LLM_BASE_URL=https://api.openai.com/v1\n' : '';
    writeFileSync(join(home, '.env'), name + '=' + key + '\n' + base, { mode: 0o600 });
    const report = run(['config'], overrides);
    assert.equal(report.status, 0, report.stderr);
    const { hindsight } = JSON.parse(report.stdout).requested;
    assert.equal(hindsight.provider, saved().hindsight.provider);
    assert.equal(hindsight.model, saved().hindsight.model);
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
      import { settings } from './scripts/settings.mjs';
      import { generationEnvironment } from './scripts/managed-memory.mjs';
      const env = generationEnvironment(settings().values.hindsight);
      if (env.HINDSIGHT_API_LLM_API_KEY !== process.env[${JSON.stringify(name)}] ||
          env.HINDSIGHT_API_LLM_BASE_URL === 'http://127.0.0.1:1') process.exitCode = 1;
    `], { env: { ...overrides, PATH: process.env.PATH, HOME: home, JOBBER_HOME: home }, encoding: 'utf8' });
    assert.equal(child.status, 0, child.stderr);
  }
});

test('an xAI key uses Grok for both roles and never authorizes OpenAI or SuperGrok', () => {
  const { home, run, saved } = installation();
  const key = randomBytes(32).toString('hex');
  const grok = installedDefault('xai-oauth');
  const args = ['setup', '--json', '--provider', 'xai', '--model', grok, '--channel', 'terminal'];
  const source = { XAI_API_KEY: key, AGENT_DATA_API_KEY: 'local input' };
  const undecided = JSON.parse(run(args, source).stdout);
  assert.equal(undecided.memory.provider, 'xai');
  assert.equal(undecided.memory.credential, 'XAI_API_KEY');
  assert.deepEqual(undecided.missing, ['memory-model']);
  assert.match(undecided.memory.message, /xAI Grok/);
  writeFileSync(join(home, '.env'), 'XAI_API_KEY=' + key + '\n', { mode: 0o600 });
  const result = run([...args, '--memory-model', grok, '--apply'], source);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(!result.stdout.includes(key));
  assert.equal(saved().hindsight.model, grok);
  const restart = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import { settings } from './scripts/settings.mjs';
    import { checkManagedLaunch, generationEnvironment } from './scripts/managed-memory.mjs';
    const h = settings().values.hindsight;
    assert.equal(h.provider, 'xai');
    checkManagedLaunch(h);
    const child = generationEnvironment(h);
    assert.equal(child.HINDSIGHT_API_LLM_PROVIDER, 'openai');
    assert.equal(child.HINDSIGHT_API_LLM_BASE_URL, 'https://api.x.ai/v1');
    assert.equal(child.HINDSIGHT_API_LLM_MODEL, h.model);
    assert.ok(child.HINDSIGHT_API_LLM_API_KEY === process.env.XAI_API_KEY);
    assert.equal(child.OPENAI_API_KEY, undefined);
    assert.equal(child.XAI_API_KEY, undefined);
  `], { encoding: 'utf8', env: { HOME: home, JOBBER_HOME: home, PATH: process.env.PATH,
    JOBBER_HINDSIGHT_PYTHON: python, OPENAI_API_KEY: randomBytes(32).toString('hex') } });
  assert.equal(restart.status, 0, restart.stderr);
});

test('a LiteLLM pairing binds its backend namespace, address and credential across creator paths', async () => {
  const { generationEnvironment } = await import('../scripts/managed-memory.mjs');
  const key = randomBytes(32).toString('hex');
  const chat = 'deepseek-v4-flash';
  const model = 'deepseek-ai/DeepSeek-V4-Flash';
  process.env.DEEPINFRA_API_KEY = key;
  try {
    const first = generationEnvironment({ provider: 'deepinfra', model });
    assert.equal(first.HINDSIGHT_API_LLM_PROVIDER, 'litellm');
    assert.equal(first.HINDSIGHT_API_LLM_MODEL, 'deepinfra/deepseek-ai/DeepSeek-V4-Flash');
    assert.equal(first.HINDSIGHT_API_LLM_BASE_URL, 'https://api.deepinfra.com/v1/openai');
    assert.ok(first.HINDSIGHT_API_LLM_API_KEY === key);
    const again = generationEnvironment({ provider: 'deepinfra', model: first.HINDSIGHT_API_LLM_MODEL });
    assert.equal(again.HINDSIGHT_API_LLM_MODEL, first.HINDSIGHT_API_LLM_MODEL);
    const { run } = installation();
    const review = JSON.parse(run([...setupArgs, '--json', '--memory-provider', 'alibaba']).stdout);
    assert.ok(review.missing.includes('ALIBABA_API_KEY') && review.missing.includes('memory-model'));
    const regional = generationEnvironment({ provider: 'alibaba', model: chat });
    assert.equal(regional.HINDSIGHT_API_LLM_BASE_URL, 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1');
    assert.equal(regional.HINDSIGHT_API_LLM_MODEL, 'dashscope/deepseek-v4-flash');
  } finally { delete process.env.DEEPINFRA_API_KEY; }
});

test('a chat-only connection asks for managed generation without assuming its credentials or editing an external service', () => {
  const { run, config } = installation();
  const args = ['setup', '--json', '--provider', 'open-responses', '--model', installedDefault('openai')];
  const source = { OPEN_RESPONSES_URL: 'https://api.openai.com/v1/responses' };
  const inspect = (...options) => JSON.parse(run([...args, ...options], source).stdout);
  const review = inspect();
  assert.ok(review.missing.includes('memory-provider'));
  assert.match(review.memory.message, /--memory-provider/);
  const managed = inspect('--memory-provider', 'openai-responses');
  assert.equal(managed.memory.model, installedDefault('openai-responses'));
  assert.equal(managed.memory.credential, 'OPENAI_API_KEY');
  assert.ok(!managed.missing.includes('memory-provider'));
  const external = inspect('--memory', 'external');
  assert.equal(external.memory.mode, 'external');
  assert.ok(!external.missing.includes('memory-provider'));
  assert.equal(existsSync(config), false);
});

test('LiteLLM Router requires a private default group and cannot be set up by entering a model name', () => {
  const { run, config } = installation();
  const raw = JSON.parse(run([...setupArgs, '--json', '--memory-provider', 'litellm']).stdout);
  assert.ok(raw.missing.includes('memory-model'));
  assert.match(raw.memory.message, /backend\/model/);
  assert.ok(Object.hasOwn(raw.credentials, 'HINDSIGHT_API_LLM_API_KEY'));
  const args = [...setupArgs, '--json', '--memory-provider', 'litellmrouter'];
  const setting = 'HINDSIGHT_API_LLM_LITELLMROUTER_CONFIG';
  const missing = JSON.parse(run(args).stdout);
  assert.deepEqual(missing.missing.filter(name => name.endsWith('_LITELLMROUTER_CONFIG')), [setting]);
  assert.equal(missing.memory.model, 'default');
  assert.ok(!missing.missing.includes('memory-model'));
  assert.match(missing.next, /default/);
  // The installed provider's own documented Router example. No Router starts.
  const example = execFileSync(python, ['-I', '-B', '-c', `
from importlib.util import find_spec
from pathlib import Path
import ast
path = Path(find_spec("hindsight_api").origin).parent / "engine/providers/litellm_router_llm.py"
doc = ast.get_docstring(ast.parse(path.read_text()))
print(doc.rsplit("::", 1)[1].strip())
  `], { encoding: 'utf8' }).trim();
  const configured = run(args, { [setting]: example });
  assert.equal(configured.status, 0, configured.stderr);
  assert.ok(!JSON.parse(configured.stdout).missing.includes(setting));
  assert.ok(!configured.stdout.includes('gpt-4o-mini'));
  assert.equal(existsSync(config), false);
});

test('a memory-only token, sign-in and federated identity expose only the chosen authorization to the server', async () => {
  const { generationEnvironment } = await import('../scripts/managed-memory.mjs');
  const token = randomBytes(32).toString('hex');
  const access = {
    COPILOT_GITHUB_TOKEN: token, ANTHROPIC_API_KEY: token, GH_TOKEN: token,
    ANTHROPIC_FEDERATION_RULE_ID: 'local input',
    ANTHROPIC_ORGANIZATION_ID: 'local input',
    ANTHROPIC_IDENTITY_TOKEN_FILE: '/var/run/secrets/anthropic.com/token',
  };
  Object.assign(process.env, access);
  try {
    const copilot = generationEnvironment({ provider: 'github-copilot-token' });
    assert.equal(copilot.HINDSIGHT_API_LLM_PROVIDER, 'github-copilot');
    assert.ok(copilot.COPILOT_GITHUB_TOKEN === token);
    assert.equal(copilot.GH_TOKEN, undefined);
    assert.equal(copilot.ANTHROPIC_IDENTITY_TOKEN_FILE, undefined);
    assert.equal(copilot.HINDSIGHT_API_LLM_API_KEY, undefined);
    assert.equal(generationEnvironment({ provider: 'github-copilot' }).COPILOT_GITHUB_TOKEN, undefined);
    const federated = generationEnvironment({ provider: 'anthropic-federation' });
    assert.equal(federated.HINDSIGHT_API_LLM_PROVIDER, 'anthropic');
    assert.equal(federated.ANTHROPIC_IDENTITY_TOKEN_FILE, access.ANTHROPIC_IDENTITY_TOKEN_FILE);
    assert.equal(federated.ANTHROPIC_API_KEY, undefined);
    assert.equal(federated.HINDSIGHT_API_LLM_API_KEY, undefined);
    assert.equal(federated.COPILOT_GITHUB_TOKEN, undefined);
    assert.equal(generationEnvironment({ provider: 'anthropic' }).ANTHROPIC_FEDERATION_RULE_ID, undefined);
    const { run } = installation();
    for (const id of ['cursor-key', 'claude-code-token', 'opencode-go']) {
      const view = JSON.parse(run([...setupArgs, '--json', '--memory-provider', id]).stdout);
      assert.ok(view.missing.includes('HINDSIGHT_API_LLM_API_KEY'), id);
    }
  } finally { for (const name of Object.keys(access)) delete process.env[name]; }
});

test('named memory credentials stay bound to the general Z.AI service or an explicit Ark address', async () => {
  const { generationEnvironment } = await import('../scripts/managed-memory.mjs');
  const key = randomBytes(32).toString('hex');
  process.env.ZAI_API_KEY = key;
  process.env.VOLCANO_API_KEY = key;
  try {
    const standard = generationEnvironment({ provider: 'zai-api' });
    assert.equal(standard.HINDSIGHT_API_LLM_PROVIDER, 'zai');
    assert.equal(standard.HINDSIGHT_API_LLM_BASE_URL, 'https://api.z.ai/api/paas/v4');
    assert.ok(standard.HINDSIGHT_API_LLM_API_KEY === key);
    const original = generationEnvironment({ provider: 'zai' });
    assert.equal(original.HINDSIGHT_API_LLM_BASE_URL, undefined);
    assert.equal(original.HINDSIGHT_API_LLM_API_KEY, undefined);
    assert.throws(() => generationEnvironment({ provider: 'volcano' }), /Ark/);
    const ark = 'https://ark.cn-beijing.volces.com/api/v3';
    process.env.VOLCANO_BASE_URL = ark;
    const selected = generationEnvironment({ provider: 'volcano' });
    assert.equal(selected.HINDSIGHT_API_LLM_BASE_URL, ark);
    assert.ok(selected.HINDSIGHT_API_LLM_API_KEY === key);
    process.env.HINDSIGHT_API_LLM_API_KEY = key;
    delete process.env.VOLCANO_BASE_URL;
    assert.throws(() => generationEnvironment({ provider: 'volcano' }), /Ark/);
    process.env.HINDSIGHT_API_LLM_BASE_URL = 'https://api.z.ai/api/coding/paas/v4';
    assert.throws(() => generationEnvironment({ provider: 'zai-api' }), /HINDSIGHT_API_LLM_BASE_URL/);
    const retained = generationEnvironment({ provider: 'zai' });
    assert.equal(retained.HINDSIGHT_API_LLM_BASE_URL, 'https://api.z.ai/api/coding/paas/v4');
    assert.ok(retained.HINDSIGHT_API_LLM_API_KEY === key);
  } finally {
    for (const name of ['VOLCANO_BASE_URL', 'VOLCANO_API_KEY', 'ZAI_API_KEY', 'HINDSIGHT_API_LLM_BASE_URL',
      'HINDSIGHT_API_LLM_API_KEY']) delete process.env[name];
  }
});

test('Azure memory never falls through to a public OpenAI default or another resource', async () => {
  const { generationEnvironment } = await import('../scripts/managed-memory.mjs');
  const provider = 'azure';
  assert.throws(() => generationEnvironment({ provider }), /AZURE_RESOURCE_NAME/);
  try {
    // Microsoft documents this literal example. No HTTP request is made.
    process.env.AZURE_RESOURCE_NAME = 'YOUR-RESOURCE-NAME';
    assert.equal(generationEnvironment({ provider }).HINDSIGHT_API_LLM_BASE_URL,
      'https://YOUR-RESOURCE-NAME.openai.azure.com/openai/v1');
    process.env.AZURE_RESOURCE_NAME = 'user@localhost:8080/#';
    assert.throws(() => generationEnvironment({ provider }), /AZURE_RESOURCE_NAME/);
  } finally { delete process.env.AZURE_RESOURCE_NAME; }
});

test('a saved plan grant and a dedicated Copilot credential stay with the selected account in a fresh shell', () => {
  const { home } = installation();
  const file = join(home, '.env');
  const credential = randomBytes(32).toString('hex');
  writeFileSync(file, 'HINDSIGHT_API_LLM_CHATGPT_HOME=private-grant\n' +
    'HINDSIGHT_API_XAI_OAUTH_TOKEN_PATH=private-xai\nCOPILOT_GITHUB_TOKEN=' + credential + '\n', { mode: 0o600 });
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import { savedEnvironment, eveEnvironment } from './scripts/settings.mjs';
    import { generationEnvironment } from './scripts/managed-memory.mjs';
    import { memoryGrantOptions } from './scripts/setup-memory.mjs';
    const session = memoryGrantOptions().env;
    const chat = generationEnvironment({ provider: 'chatgpt' });
    assert.equal(session.HINDSIGHT_API_LLM_CHATGPT_HOME, 'private-grant');
    assert.equal(session.HINDSIGHT_API_LLM_CHATGPT_HOME, chat.HINDSIGHT_API_LLM_CHATGPT_HOME);
    const grok = generationEnvironment({ provider: 'xai-oauth' });
    assert.equal(grok.HINDSIGHT_API_XAI_OAUTH_TOKEN_PATH, 'private-xai');
    assert.equal(grok.HINDSIGHT_API_XAI_OAUTH_BASE_URL, undefined);
    const copilot = generationEnvironment({ provider: 'github-copilot-token' });
    assert.ok(copilot.COPILOT_GITHUB_TOKEN === savedEnvironment.COPILOT_GITHUB_TOKEN);
    assert.equal(eveEnvironment({}).COPILOT_GITHUB_TOKEN, undefined);
  `], { env: { PATH: process.env.PATH, HOME: home, JOBBER_HOME: home,
    HINDSIGHT_API_LLM_CHATGPT_HOME: 'other-grant', HINDSIGHT_API_XAI_OAUTH_TOKEN_PATH: 'other-xai',
    HINDSIGHT_API_XAI_OAUTH_BASE_URL: 'http://127.0.0.1:1', COPILOT_GITHUB_TOKEN: randomBytes(32).toString('hex') },
  encoding: 'utf8' });
  assert.equal(child.status, 0, child.stderr);
});

test('Perplexity Orchestrator keeps its own API path and creator ID apart from Agent and legacy Sonar', async () => {
  const { generationEnvironment, memoryConnection } = await import('../scripts/managed-memory.mjs');
  const { connectionIdentity } = await import('../models/connections.mjs');
  const token = randomBytes(32).toString('hex');
  process.env.PERPLEXITY_API_KEY = token;
  try {
    const provider = 'perplexity-orchestrator';
    const model = 'openai/gpt-6-luna';
    const { route, credential } = memoryConnection(provider);
    assert.equal(credential, 'PERPLEXITY_API_KEY');
    assert.notEqual(connectionIdentity(route), connectionIdentity('perplexity'));
    const child = generationEnvironment({ provider, model });
    assert.equal(child.HINDSIGHT_API_LLM_PROVIDER, 'openai');
    assert.equal(child.HINDSIGHT_API_LLM_BASE_URL, 'https://api.perplexity.ai/orchestrator/v1');
    assert.equal(child.HINDSIGHT_API_LLM_MODEL, model);
    assert.ok(child.HINDSIGHT_API_LLM_API_KEY === token);
    const legacy = generationEnvironment({ provider: 'litellm', model: 'perplexity/sonar' });
    assert.equal(legacy.HINDSIGHT_API_LLM_MODEL, 'perplexity/sonar');
    assert.ok(!legacy.HINDSIGHT_API_LLM_API_KEY);
  } finally { delete process.env.PERPLEXITY_API_KEY; }
});

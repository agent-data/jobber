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
  const result = run(setupArgs, { HINDSIGHT_API_LLM_BASE_URL: 'https://ai-gateway.vercel.sh/v1', HINDSIGHT_API_LLM_MODEL: 'openai/gpt-4.1',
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
    HINDSIGHT_API_LLM_BASE_URL: 'https://ai-gateway.vercel.sh/v1', HINDSIGHT_API_LLM_MODEL: 'openai/gpt-4.1',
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
  assert.ok(Object.hasOwn(raw.credentials, 'JOBBER_LITELLM_API_KEY'));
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
    for (const [id, slot] of [['cursor-key', 'JOBBER_CURSOR_API_KEY'], ['claude-code-token', 'JOBBER_CLAUDE_CODE_SETUP_TOKEN'],
      ['opencode-go', 'JOBBER_OPENCODE_GO_API_KEY']]) {
      const view = JSON.parse(run([...setupArgs, '--json', '--memory-provider', id]).stdout);
      assert.ok(view.missing.includes(slot), id);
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
  const { generationEnvironment, memoryConnection, memoryProvider } = await import('../scripts/managed-memory.mjs');
  assert.equal(memoryProvider('perplexity'), undefined);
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

test('a returning owner can review or discard a newly dedicated credential without moving a committed one', () => {
  const { home, run, saved } = installation();
  const initial = run(setupArgs);
  assert.equal(initial.status, 0, initial.stderr);
  const before = saved();
  const draft = save => spawnSync(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import { privateInputs } from './scripts/setup-credentials.mjs';
    import { setup, setupCandidate, readSettingsFile } from './scripts/settings.mjs';
    const inputs = privateInputs();
    const initial = readSettingsFile();
    const { main } = initial.models;
    const key = 'JOBBER_CURSOR_API_KEY';
    const edit = { memory: 'managed', 'memory-provider': 'cursor-key' };
    const proposal = setupCandidate(initial, main, edit);
    assert.equal(proposal.hindsight.provider, 'cursor-key');
    await inputs.collect(key, { stdin: true, wizard: true });
    assert.deepEqual(setupCandidate(initial, main, edit), proposal);
    if (${save}) {
      setup(main, edit, undefined, [], inputs, { names: [key] });
      const { generationEnvironment } = await import('./scripts/managed-memory.mjs');
      assert.ok(generationEnvironment(readSettingsFile().hindsight).HINDSIGHT_API_LLM_API_KEY === process.env[key]);
      assert.ok(!generationEnvironment(initial.hindsight).HINDSIGHT_API_LLM_API_KEY);
    } else {
      inputs.discard([key]);
      assert.ok(!process.env[key]);
      assert.deepEqual(readSettingsFile(), initial);
    }
  `], { input: randomBytes(32).toString('hex'), encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: home, JOBBER_HOME: home, JOBBER_HINDSIGHT_PYTHON: python } });
  const cancel = draft(false);
  assert.equal(cancel.status, 0, cancel.stderr);
  assert.deepEqual(saved(), before);
  const commit = draft(true);
  assert.equal(commit.status, 0, commit.stderr);
  assert.equal(saved().hindsight.provider, 'cursor-key');
  assert.deepEqual(saved().models, before.models);
  const next = run([...setupArgs, '--json', '--memory-provider', 'opencode-go']);
  assert.ok(JSON.parse(next.stdout).missing.includes('JOBBER_OPENCODE_GO_API_KEY'));
  // A stopped writer can leave the new private entry with the old settings.
  writeFileSync(join(home, 'config.json'), JSON.stringify(before));
  const interrupted = JSON.parse(run([...setupArgs, '--json']).stdout);
  assert.equal(interrupted.memory.credential, before.hindsight.provider.toUpperCase() + '_API_KEY');
  assert.ok(interrupted.missing.includes(interrupted.memory.credential));
  const key = randomBytes(32).toString('hex');
  const blocked = run([...setupArgs, '--json', '--memory-provider', 'cursor-key'], { HINDSIGHT_API_LLM_API_KEY: key });
  assert.match(blocked.stderr + blocked.stdout, /previous provider/);
});

test('a raw LiteLLM model can change within a backend but cannot take another backend’s credential', () => {
  const { run, saved, home } = installation();
  const args = [...setupArgs, '--memory-provider', 'litellm', '--memory-model'];
  const first = run(setupArgs, { HINDSIGHT_API_LLM_PROVIDER: 'litellm', HINDSIGHT_API_LLM_MODEL: 'openai/gpt-4o-mini' });
  assert.equal(first.status, 0, first.stderr);
  const token = randomBytes(32).toString('hex');
  writeFileSync(join(home, '.env'), 'HINDSIGHT_API_LLM_API_KEY=' + token + '\n', { mode: 0o600 });
  const same = run([...args, 'openai/gpt-4.1', '--json']);
  assert.equal(same.status, 0, same.stderr);
  const changed = run([...args, 'anthropic/claude-sonnet-4', '--json']);
  assert.match(changed.stdout + changed.stderr, /LiteLLM backend/);
  assert.ok(!(changed.stdout + changed.stderr).includes(token));
  assert.equal(saved().hindsight.model, 'openai/gpt-4o-mini');
  const operation = run([...setupArgs, '--json'], { HINDSIGHT_API_RETAIN_LLM_MODEL: 'anthropic/claude-sonnet-4' });
  assert.ok(JSON.parse(operation.stdout).missing.includes('HINDSIGHT_API_RETAIN_LLM_API_KEY'));
});

test('active Router members and SuperGrok overrides keep their own configuration and approvals', async () => {
  const { run } = installation();
  const { generationRoute } = await import('../scripts/managed-memory.mjs');
  const indexed = JSON.parse(run([...setupArgs, '--json'], {
    HINDSIGHT_API_LLM_1_PROVIDER: 'litellmrouter', HINDSIGHT_API_LLM_STRATEGY: '{"mode":"failover"}',
  }).stdout);
  assert.ok(indexed.missing.includes('HINDSIGHT_API_LLM_1_LITELLMROUTER_CONFIG'));
  const name = 'HINDSIGHT_API_XAI_OAUTH_BASE_URL';
  process.env[name] = 'http://127.0.0.1:1/v1';
  try {
    for (const field of ['HINDSIGHT_API_REFLECT_LLM_PROVIDER', 'HINDSIGHT_API_LLM_1_PROVIDER']) {
      process.env[field] = 'XAI-OAUTH';
      const before = generationRoute('chatgpt', new Set());
      assert.ok(before.endpoints.includes(name));
      delete process.env[field];
      assert.notEqual(before.digest, generationRoute('chatgpt', new Set()).digest);
    }
  } finally {
    delete process.env[name];
    delete process.env.HINDSIGHT_API_REFLECT_LLM_PROVIDER;
    delete process.env.HINDSIGHT_API_LLM_1_PROVIDER;
  }
});

test('retain key alone keeps the installed budget and legacy command credentials stay visible', async () => {
  const { memorySetup } = await import('../scripts/managed-memory.mjs');
  const gemini = { provider: 'gemini', python };
  const initial = memorySetup(gemini);
  const key = 'HINDSIGHT_API_LLM_API_KEY';
  const token = randomBytes(32).toString('hex');
  process.env.HINDSIGHT_API_RETAIN_LLM_API_KEY = token;
  try {
    assert.equal(memorySetup(gemini).maxCompletion, initial.maxCompletion);
    delete process.env.HINDSIGHT_API_RETAIN_LLM_API_KEY;
    process.env[key] = token;
    for (const [provider, route] of [['cursor', 'cursor-key'], ['CURSOR', 'cursor-key'], ['claude-code', 'claude-code-token']]) {
      const legacy = memorySetup({ provider, python });
      assert.equal(legacy.credential, key);
      assert.equal(legacy.route, route);
      assert.equal(legacy.provider, provider);
      assert.ok(!legacy.message.includes(token));
    }
  } finally {
    delete process.env[key];
    delete process.env.HINDSIGHT_API_RETAIN_LLM_API_KEY;
  }
  const { run } = installation();
  const conflict = run([...setupArgs, '--json', '--memory-provider', 'cursor'], { [key]: token });
  assert.match(conflict.stdout + conflict.stderr, /cursor-key/);
});

test('a custom compatible route has no service default and a dedicated MiniMax pair survives review', async () => {
  const { memorySetup, generationEnvironment } = await import('../scripts/managed-memory.mjs');
  const key = randomBytes(32).toString('hex');
  process.env.HINDSIGHT_API_LLM_API_KEY = key;
  process.env.HINDSIGHT_API_LLM_BASE_URL = 'https://api.x.ai/v1';
  try {
    const proposed = memorySetup({ provider: 'openai', python });
    assert.ok(proposed.requiresModel || proposed.defaultModel);
    assert.equal(proposed.model, undefined);
    assert.ok(memorySetup({ provider: 'OpenAI', python }).requiresModel);
    assert.equal(memorySetup({ provider: 'openai', python, model: 'grok-4.5' }).model, 'grok-4.5');
    process.env.HINDSIGHT_API_LLM_BASE_URL = 'http://127.0.0.1:1/v1';
    const child = generationEnvironment({ provider: 'minimax', model: 'minimax-m3' });
    assert.equal(child.HINDSIGHT_API_LLM_BASE_URL, process.env.HINDSIGHT_API_LLM_BASE_URL);
    assert.ok(child.HINDSIGHT_API_LLM_API_KEY === key);
  } finally {
    delete process.env.HINDSIGHT_API_LLM_API_KEY;
    delete process.env.HINDSIGHT_API_LLM_BASE_URL;
  }
});

test('Anthropic federation stays on its authority for overrides and active fallback members', async () => {
  const { memorySetup } = await import('../scripts/managed-memory.mjs');
  const provider = 'anthropic-federation';
  const input = {
    ANTHROPIC_FEDERATION_RULE_ID: 'local input', ANTHROPIC_ORGANIZATION_ID: 'local input',
    ANTHROPIC_IDENTITY_TOKEN_FILE: '/var/run/secrets/anthropic.com/token',
    HINDSIGHT_API_RETAIN_LLM_BASE_URL: 'https://api.openai.com/v1',
    HINDSIGHT_API_LLM_1_PROVIDER: 'anthropic', HINDSIGHT_API_LLM_STRATEGY: '{"mode":"failover"}',
    HINDSIGHT_API_LLM_1_BASE_URL: 'https://api.openai.com/v1',
  };
  Object.assign(process.env, input);
  try {
    const review = memorySetup({ provider, python });
    assert.ok(review.missing.includes('HINDSIGHT_API_RETAIN_LLM_API_KEY'));
    assert.ok(review.missing.includes('HINDSIGHT_API_LLM_1_API_KEY'));
    process.env.HINDSIGHT_API_RETAIN_LLM_BASE_URL = 'https://api.anthropic.com/v1';
    process.env.HINDSIGHT_API_LLM_1_BASE_URL = 'https://api.anthropic.com';
    assert.deepEqual(memorySetup({ provider, python }).missing, []);
  } finally { for (const field of Object.keys(input)) delete process.env[field]; }
});

test('LiteLLM cannot inherit ambient Hub credentials or transfer a key between Hugging Face URLs', async () => {
  const { generationEnvironment, memorySetup } = await import('../scripts/managed-memory.mjs');
  const input = {
    HF_API_BASE: 'http://127.0.0.1:1/v1', HF_TOKEN: randomBytes(32).toString('hex'),
    HINDSIGHT_API_LLM_API_KEY: randomBytes(32).toString('hex'),
    HINDSIGHT_API_RETAIN_LLM_MODEL: 'huggingface/http://127.0.0.1:1/v1',
  };
  Object.assign(process.env, input);
  try {
    const choice = { provider: 'litellm', model: 'huggingface/https://router.huggingface.co/v1', python };
    const child = generationEnvironment(choice);
    assert.equal(child.HF_API_BASE, undefined);
    assert.ok(!child.HF_TOKEN);
    assert.ok(memorySetup(choice).missing.includes('HINDSIGHT_API_RETAIN_LLM_API_KEY'));
    delete process.env.HINDSIGHT_API_RETAIN_LLM_MODEL;
    const prior = { provider: 'LiteLLM', model: choice.model };
    assert.throws(() => memorySetup({ ...prior, model: input.HINDSIGHT_API_RETAIN_LLM_MODEL, python }, {}, prior),
      /LiteLLM backend/);
  } finally { for (const field of Object.keys(input)) delete process.env[field]; }
});

test('endpoint-valued LiteLLM models are named for approval without exposing private paths', () => {
  const { run } = installation();
  const model = 'huggingface/http://127.0.0.1:1/v1';
  const review = run([...setupArgs, '--json', '--memory-provider', 'litellm', '--memory-model', model],
    { HINDSIGHT_API_RETAIN_LLM_MODEL: model });
  assert.equal(review.status, 0, review.stderr);
  assert.ok(!review.stdout.includes('127.0.0.1:1/'));
  const { endpoints } = JSON.parse(review.stdout);
  assert.ok(endpoints.includes('HINDSIGHT_API_LLM_MODEL'));
  assert.ok(endpoints.includes('HINDSIGHT_API_RETAIN_LLM_MODEL'));
});

test('scoped command credentials outrank a shell substitution and stay out of Eve', () => {
  const { home } = installation();
  writeFileSync(join(home, '.env'), 'JOBBER_CURSOR_API_KEY=' + randomBytes(32).toString('hex') + '\n', { mode: 0o600 });
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import { savedEnvironment, eveEnvironment } from './scripts/settings.mjs';
    import { generationEnvironment } from './scripts/managed-memory.mjs';
    const command = generationEnvironment({ provider: 'cursor-key' });
    assert.ok(command.HINDSIGHT_API_LLM_API_KEY === savedEnvironment.JOBBER_CURSOR_API_KEY);
    assert.ok(!generationEnvironment({ provider: 'anthropic' }).HINDSIGHT_API_LLM_API_KEY);
    assert.ok(!eveEnvironment({}).JOBBER_CURSOR_API_KEY);
  `], { env: { PATH: process.env.PATH, HOME: home, JOBBER_HOME: home, JOBBER_CURSOR_API_KEY: randomBytes(32).toString('hex') },
  encoding: 'utf8' });
  assert.equal(child.status, 0, child.stderr);
});

test('Bedrock memory approval names the effective private AWS endpoint with unrelated chat', () => {
  const { run } = installation();
  const args = ['setup', '--json', '--provider', 'openai', '--model', 'gpt-5', '--memory', 'managed',
    '--memory-provider', 'bedrock', '--memory-model', 'us.amazon.nova-2-lite-v1:0', '--timezone', 'America/New_York', '--channel', 'terminal'];
  const env = { AWS_PROFILE: 'default', AWS_REGION: 'us-west-2', AWS_ENDPOINT_URL: 'http://localhost:8889' };
  for (const name of ['AWS_ENDPOINT_URL', 'AWS_ENDPOINT_URL_BEDROCK_RUNTIME', 'JOBBER_MEMORY_AWS_ENDPOINT_URL_BEDROCK_RUNTIME']) {
    if (name.startsWith('JOBBER_MEMORY_')) Object.assign(env, { JOBBER_MEMORY_AWS_PROFILE: 'default',
      JOBBER_MEMORY_AWS_REGION: 'us-west-2', JOBBER_MEMORY_AWS_ENDPOINT_URL: 'http://localhost:8891' });
    if (name.endsWith('RUNTIME')) env[name] = 'http://localhost:8890';
    const result = run(args, env);
    assert.equal(result.status, 0, result.stderr);
    const { memory, endpoints } = JSON.parse(result.stdout);
    assert.deepEqual(memory.missing, []);
    assert.deepEqual(endpoints, [name]);
    assert.doesNotMatch(result.stdout, /localhost/);
  }
});

test('installed cloud clients resolve the selected profile, ADC project, key and actual deployment', () => {
  const { home, run } = installation();
  const env = { HOME: home, JOBBER_HOME: home, PATH: process.env.PATH, JOBBER_HINDSIGHT_PYTHON: python };
  const key = randomBytes(32).toString('hex');
  writeFileSync(join(home, '.env'), [
    'AWS_PROFILE=default', 'AWS_REGION=us-west-2', 'AWS_BEARER_TOKEN_BEDROCK=' + key,
    'GOOGLE_VERTEX_PROJECT=my-project', 'GOOGLE_VERTEX_LOCATION=global', 'CLOUDSDK_CONFIG=' + home,
    'AZURE_RESOURCE_NAME=your-resource-name', 'AZURE_API_KEY=' + key,
  ].join('\n'), { mode: 0o600 });
  const selected = run(['setup', '--provider', 'bedrock', '--model', 'openai.gpt-oss-120b-1:0']);
  assert.equal(selected.status, 0, selected.stderr);
  execFileSync(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import { randomBytes } from 'node:crypto';
    import { settings, eveEnvironment } from './scripts/settings.mjs';
    import { launchInputs } from './scripts/activation.mjs';
    import { memorySetup, generationEnvironment } from './scripts/managed-memory.mjs';
    const { values } = settings();
    const hindsight = { mode: 'managed', provider: 'bedrock', python: process.env.JOBBER_HINDSIGHT_PYTHON };
    const profile = memorySetup(hindsight, {});
    assert.equal(profile.client, 'bedrock');
    assert.equal(profile.credential, undefined);
    assert.deepEqual(profile.missing, []);
    const bearer = memorySetup({ ...hindsight, provider: 'bedrock-key' }, {});
    assert.equal(bearer.client, 'bedrock');
    assert.equal(bearer.credential, 'AWS_BEARER_TOKEN_BEDROCK');
    const vertex = memorySetup({ ...hindsight, provider: 'vertexai' }, {});
    assert.deepEqual(vertex.missing, []);
    assert.equal(vertex.client, 'vertexai');
    const azure = memorySetup({ ...hindsight, provider: 'azure' }, {});
    assert.equal(azure.requiresModel, true);
    assert.equal(azure.credential, 'AZURE_API_KEY');
    const secret = randomBytes(24);
    const snapshot = salt => launchInputs(values, eveEnvironment(values.hindsight), secret, salt);
    const first = snapshot();
    const again = snapshot(first.salt);
    assert.equal(first.generation, again.generation);
    process.env.JOBBER_MEMORY_AWS_PROFILE = 'work';
    process.env.JOBBER_MEMORY_AWS_REGION = 'us-east-1';
    const changed = snapshot(first.salt);
    assert.deepEqual(changed.chat, first.chat);
    assert.notEqual(first.generation, changed.generation);
    assert.equal(generationEnvironment(hindsight).AWS_PROFILE, 'work');
    assert.equal(eveEnvironment(values.hindsight).JOBBER_MEMORY_AWS_PROFILE, undefined);
    assert.ok(!JSON.stringify(changed).includes('work'));
    values.hindsight.provider = 'vertexai';
    const shared = snapshot(first.salt);
    assert.equal(generationEnvironment(values.hindsight).CLOUDSDK_CONFIG, process.env.HOME);
    process.env.CLOUDSDK_CONFIG = process.env.HOME + '/other';
    const moved = snapshot(first.salt);
    assert.notEqual(shared.chat.vertexai, moved.chat.vertexai);
    assert.notEqual(shared.generation, moved.generation);
    process.env.HINDSIGHT_API_LLM_VERTEXAI_PROJECT_ID = 'my-project';
    process.env.HINDSIGHT_API_LLM_VERTEXAI_REGION = 'global';
    assert.equal(generationEnvironment(values.hindsight).CLOUDSDK_CONFIG, undefined);
    process.env.JOBBER_MEMORY_CLOUDSDK_CONFIG = process.env.HOME;
    const retained = snapshot(first.salt);
    assert.equal(generationEnvironment(values.hindsight).CLOUDSDK_CONFIG, process.env.HOME);
    assert.equal(retained.generation, shared.generation);
    assert.deepEqual(retained.chat, moved.chat);
  `], { env });
});

test('built-in generation uses the installed Hindsight default, CPU settings and explicit download choice', async () => {
  const { home, run } = installation();
  const args = ['setup', '--json', '--provider', main.provider, '--model', main.model, '--memory-provider', 'llamacpp'];
  const { services, memory } = JSON.parse(run(args, { HINDSIGHT_API_LLAMACPP_MODEL_PATH: '' }).stdout);
  assert.equal(memory.model, installedDefault('llamacpp'));
  const { cachedFile, defaultRepo, defaultFile } = await import('../scripts/llamacpp.mjs');
  const installed = execFileSync(python, ['-I', '-B', '-c',
    'from hindsight_api.engine.providers import llamacpp_llm as ll; print(ll.DEFAULT_LLAMACPP_HF_REPO, ll.DEFAULT_LLAMACPP_HF_FILENAME, ll.MODELS_DIR / ll.DEFAULT_LLAMACPP_HF_FILENAME)'],
    { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: process.env.HOME, HF_HUB_OFFLINE: '1' } });
  assert.equal(installed.trim(), [defaultRepo, defaultFile, cachedFile].join(' '));
  assert.deepEqual(services.install, [], 'A custom environment belongs to the owner.');
  // Hindsight checks only llama_cpp before resolving the GGUF. The server
  // module imports the additional dependencies without loading the model.
  const server = spawnSync(python, ['-I', '-B', '-c', 'import llama_cpp.server.app'],
    { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: home, HF_HUB_OFFLINE: '1' } });
  if (server.status !== 0) {
    assert.match(server.stderr, /ModuleNotFoundError/);
    assert.match(services.issue, /local-llm.*custom environments/);
  }
  assert.equal(Boolean(services.localLLM), server.status === 0);
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import { execFileSync } from 'node:child_process';
    import { checkManagedLaunch, generationEnvironment } from './scripts/managed-memory.mjs';
    const h = { python: process.env.JOBBER_HINDSIGHT_PYTHON, provider: 'llamacpp', model: process.argv[1] };
    assert.throws(() => checkManagedLaunch(h), /Choose a GGUF/);
    process.env.HINDSIGHT_API_LLAMACPP_MODEL_PATH = '';
    const env = generationEnvironment(h);
    if (process.argv[2] === 'absent') assert.throws(() => checkManagedLaunch(h), /local-llm/);
    else assert.deepEqual(checkManagedLaunch(h), { chatgpt: false, llamacpp: true });
    execFileSync(h.python, ['-I', '-B', '-c',
      'from hindsight_api.config import HindsightConfig; c=HindsightConfig.from_env(); assert c.llamacpp_gpu_layers==0 and c.llamacpp_model_path is None and c.skip_llm_verification'],
      { env });
    process.env.HINDSIGHT_API_LLAMACPP_MODEL_PATH = '~/missing.gguf';
    assert.throws(() => checkManagedLaunch(h), /GGUF file not found/);
  `, memory.model, server.status === 0 ? 'installed' : 'absent'],
  { env: { HOME: home, JOBBER_HOME: home, PATH: process.env.PATH, JOBBER_HINDSIGHT_PYTHON: python } });
  assert.equal(result.status, 0, result.stderr.toString());
});

test('active llama.cpp memory overrides require the same approval and CPU settings as the primary', () => {
  const { env } = installation();
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import { checkManagedLaunch, generationEnvironment } from './scripts/managed-memory.mjs';
    import { servicePlan } from './scripts/setup-services.mjs';
    const h = { mode: 'managed', python: process.env.JOBBER_HINDSIGHT_PYTHON, provider: 'ollama', model: 'gemma3:12b' };
    for (const role of ['MENTAL_MODEL_REFRESH', 'RETAIN']) {
      const prefix = 'HINDSIGHT_API_' + role + '_LLM_';
      process.env[prefix + 'PROVIDER'] = 'llamacpp';
      process.env[prefix + 'MODEL'] = 'gemma-4-e2b-it';
      if (role === 'RETAIN') process.env[prefix + 'BASE_URL'] = 'http://localhost:11434/v1';
      assert.throws(() => checkManagedLaunch(h), /Choose a GGUF/);
      const plan = servicePlan(h);
      assert.match(plan.builtin.issue, /Choose a GGUF/);
      process.env.HINDSIGHT_API_LLAMACPP_MODEL_PATH = '';
      const child = generationEnvironment(h);
      assert.equal(child.HINDSIGHT_API_LLM_PROVIDER, 'ollama');
      assert.equal(child.HINDSIGHT_API_LLAMACPP_GPU_LAYERS, '0');
      assert.equal(child.HINDSIGHT_API_LLAMACPP_MODEL_PATH, '');
      if (!plan.localLLM) assert.throws(() => checkManagedLaunch(h), /local-llm/);
      else assert.deepEqual(checkManagedLaunch(h), { chatgpt: false, llamacpp: true });
      delete process.env.HINDSIGHT_API_LLAMACPP_MODEL_PATH;
      for (const suffix of ['PROVIDER', 'MODEL', 'BASE_URL']) delete process.env[prefix + suffix];
    }
  `], { env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
});

test('only reachable llama.cpp members in Hindsight’s installed chains require a GGUF', () => {
  const { run, home } = installation();
  const args = ['setup', '--json', '--provider', main.provider, '--model', main.model, '--memory-provider', 'ollama'];
  const metadata = JSON.stringify({ mode: 'metadata', routes: [{ key: 'classification', value: 'sensitive', member: 1 }] });
  for (const [active, overrides] of [
    [false, { HINDSIGHT_API_LLM_1_PROVIDER: 'llamacpp' }],
    [false, { HINDSIGHT_API_LLM_1_PROVIDER: 'ollama', HINDSIGHT_API_LLM_2_PROVIDER: 'llamacpp', HINDSIGHT_API_LLM_STRATEGY: metadata }],
    [true, { HINDSIGHT_API_LLM_1_PROVIDER: 'llamacpp', HINDSIGHT_API_LLM_STRATEGY: metadata }],
    [true, { HINDSIGHT_API_RETAIN_LLM_1_PROVIDER: 'llamacpp', HINDSIGHT_API_LLM_STRATEGY: '{"mode":"failover"}' }],
    [true, { HINDSIGHT_API_REFLECT_LLM_1_PROVIDER: 'llamacpp', HINDSIGHT_API_MENTAL_MODEL_REFRESH_LLM_STRATEGY: '{"mode":"round-robin"}' }],
  ]) {
    const result = run(args, overrides);
    assert.equal(result.status, 0, result.stderr);
    const { memory, services } = JSON.parse(result.stdout);
    assert.equal(memory.provider, 'ollama');
    assert.equal(memory.model, 'gemma3:12b');
    assert.equal(memory.llamacpp, active);
    if (active) assert.match(services.builtin.issue, /Choose a GGUF/);
    else {
      assert.equal(services.builtin, undefined);
      assert.equal(services.localLLM, undefined);
      assert.equal(services.packages['llama-cpp-python'], undefined);
      assert.equal(services.issue, undefined);
    }
  }
  assert.ok(!existsSync(join(home, '.hindsight', 'models')));
});

test('the local llama.cpp task has no independent key or remote URL to enter', () => {
  const { run } = installation();
  const result = run([...setupArgs, '--json', '--channel', 'terminal'], {
    HINDSIGHT_API_RETAIN_LLM_PROVIDER: 'llamacpp', HINDSIGHT_API_RETAIN_LLM_MODEL: 'gemma-4-e2b-it',
  });
  assert.equal(result.status, 0, result.stderr);
  const { memory, services, missing } = JSON.parse(result.stdout);
  assert.equal(memory.provider, main.provider);
  assert.match(services.builtin.issue, /Choose a GGUF/);
  assert.deepEqual(missing, ['OPENAI_API_KEY', 'AGENT_DATA_API_KEY']);
});

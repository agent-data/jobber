import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { first, main, setupArgs } from './model-catalog.mjs';

const hasUv = spawnSync('uv', ['--version'], { env: { PATH: process.env.PATH } }).status === 0;

function installation(extra = {}) {
  const home = mkdtempSync(join(tmpdir(), 'jobber-wizard-'));
  const run = (args, input) => spawnSync(process.execPath, ['scripts/jobber.mjs', ...args], {
    env: { HOME: home, PATH: process.env.PATH, JOBBER_HOME: home, EVE_TELEMETRY_DISABLED: '1', ...extra },
    encoding: 'utf8', input,
  });
  const inspect = (...args) => {
    const result = run(['setup', '--json', ...args]);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    return JSON.parse(result.stdout);
  };
  return { home, run, inspect };
}

test('setup applies modifiers to the saved main model and reports requested priority for each role', () => {
  const { inspect, run } = installation({ JOBBER_HINDSIGHT_MODE: 'external' });
  const saved = run(['setup', '--provider', 'gateway', '--model', first.slug, '--speed', 'fast', '--reasoning', 'high']);
  assert.equal(saved.status, 0, saved.stderr);
  const standard = inspect('--speed', 'standard');
  for (const role of ['main', 'quick', 'deep']) {
    assert.equal(standard.models[role].speed, 'standard');
    assert.equal(standard.models[role].reasoning, 'high');
  }
  assert.doesNotMatch(standard.notices.join(' '), /Priority requested/);
  const reasoning = inspect('--reasoning', 'provider-default');
  assert.equal(reasoning.models.main.reasoning, 'provider-default');
  assert.equal(reasoning.models.main.speed, 'fast');
  const context = inspect('--context-window', String(first.contextWindowTokens));
  assert.equal(context.models.main.modelContextWindowTokens, first.contextWindowTokens);
  assert.equal(context.modelReadiness.main.windowSource, 'explicit');
  assert.deepEqual(inspect().models.main, { provider: 'gateway', model: first.slug, speed: 'fast', reasoning: 'high' });
  assert.ok(inspect('--provider', main.provider).missing.includes('model'));
  assert.ok(inspect('--model', '').missing.includes('model'));
  assert.deepEqual(inspect(...setupArgs.slice(1)).models.main, main);
  assert.equal(run(['setup', '--provider', 'gateway', '--model', first.slug, '--speed', 'standard']).status, 0);
  assert.match(inspect('--speed', 'fast').notices.join(' '), /Priority requested/);
  assert.equal(run(setupArgs).status, 0);
  assert.equal(run(['setup', '--json', '--speed', 'fast']).status, 1);
});

test('setup reports ChatGPT priority after Eve trims the model ID', () => {
  const { inspect } = installation();
  const review = inspect('--provider', 'chatgpt', '--model', 'openai/gpt-6-luna-fast ');
  assert.match(review.notices.join(' '), /Priority requested for main, deep, quick/);
});

test('a missing ChatGPT window stays diagnostic only before and after saving the model', () => {
  const { inspect, run } = installation({ JOBBER_HINDSIGHT_MODE: 'external' });
  const choice = ['--provider', 'chatgpt', '--model', 'gpt-6-luna-fast'];
  function checkProposed() {
    const { main, deep } = inspect(...choice).modelReadiness;
    assert.equal(main.status, 'unknown-capacity');
    assert.equal(main.next, undefined);
    assert.deepEqual(deep, main);
  }
  checkProposed();
  assert.equal(run(setupArgs).status, 0);
  checkProposed();
  assert.equal(run(['setup', ...choice]).status, 0);
  const saved = inspect().modelReadiness;
  assert.equal(saved.main.status, 'unknown-capacity');
  assert.equal(saved.main.next, undefined);
  assert.deepEqual(saved.deep, saved.main);
});

test('setup promises a serving limit check only for selections Jobber can inspect locally', () => {
  const { inspect } = installation({ JOBBER_HINDSIGHT_MODE: 'external' });
  const review = (provider, model) => inspect('--provider', provider, '--model', model).modelReadiness.main.next;
  assert.match(review('ollama', 'gpt-oss:20b'), /checks the serving limit/);
  assert.doesNotMatch(review('ollama', 'gpt-oss:120b-cloud'), /checks the serving limit/);
});

test('setup reports known limits of an independent quick model without changing the saved selection', () => {
  const id = 'gpt-5.4-pro';
  const env = { JOBBER_HINDSIGHT_MODE: 'external' };
  const { home, run, inspect } = installation(env);
  assert.equal(run(setupArgs).status, 0);
  const path = join(home, 'config.json');
  const saved = JSON.parse(readFileSync(path, 'utf8'));
  saved.models.quick = { provider: 'openai', model: id, reasoning: 'provider-default' };
  writeFileSync(path, JSON.stringify(saved));
  const local = inspect();
  assert.deepEqual(local.models.quick, saved.models.quick);
  assert.match(local.modelReadiness.quick.next, /structured output.*models.quick/);
  assert.deepEqual(local.models.main, main);
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), saved);

  const override = { ...env, JOBBER_QUICK_MODEL: id };
  const direct = installation(override).inspect(...setupArgs.slice(1));
  assert.match(direct.modelReadiness.quick.next, /structured output.*JOBBER_QUICK_MODEL/);
  const custom = installation({ ...override, OPENAI_BASE_URL: 'http://127.0.0.1:1/v1' }).inspect(...setupArgs.slice(1));
  assert.equal(custom.modelReadiness.quick.status, 'adapter-constructed');
  assert.equal(custom.modelReadiness.quick.next, undefined);

  // Ollama can route cloud models over the same local API as a local pull.
  for (const model of ['gpt-oss:120b-cloud', 'gpt-oss:120b:cloud', 'gpt-oss:20b']) {
    saved.models.quick = { provider: 'ollama', model, reasoning: 'provider-default' };
    writeFileSync(path, JSON.stringify(saved));
    const { quick } = inspect().modelReadiness;
    assert.equal(quick.status, 'adapter-constructed');
    if (model === 'gpt-oss:20b') assert.equal(quick.next, undefined);
    else assert.match(quick.next, /structured output.*models.quick/);
  }
});

test('phone recovery keeps new choices through first apply and repairs only saved connections', () => {
  const { inspect, run, home } = installation({ JOBBER_HINDSIGHT_MODE: 'external' });
  const channels = ['--channel', 'imessage', '--channel', 'telegram', '--telegram-poll', 'telegram',
    '--channel', 'telegram:work', '--telegram-webhook', 'telegram:work'];
  for (const review of [inspect(...channels), inspect(...channels, ...setupArgs.slice(1))]) {
    assert.doesNotMatch(JSON.stringify(review.connections), /--repair/);
    assert.match(review.connections[0].next, /--channel linq/);
    assert.match(review.connections[1].next, /--channel telegram --telegram-poll telegram/);
    assert.match(review.connections[2].next, /--channel telegram:work --telegram-webhook telegram:work/);
    if (review.models) {
      assert.equal(review.enrollment.next, review.connections[0].next);
      assert.equal(review.phones[0].next, review.enrollment.next);
    }
  }
  assert.equal(run(setupArgs).status, 0);
  const path = join(home, 'config.json');
  const saved = JSON.parse(readFileSync(path, 'utf8'));
  saved.connections = [{ id: 'linq', channel: 'linq' }, { id: 'telegram', channel: 'telegram', telegram: { mode: 'poll' } }];
  writeFileSync(path, JSON.stringify(saved));
  const reopened = inspect();
  for (const connection of reopened.connections) {
    const repair = '--repair ' + connection.id;
    assert.ok(connection.next.includes(repair), connection.next);
    assert.deepEqual(inspect(...repair.split(' ')).repairing, [connection.id]);
  }
  assert.match(reopened.enrollment.next, /npm run --silent setup -- --json --repair linq/);
  assert.equal(reopened.preparingPhone, false);
});

test('Telegram repair advice preserves a proposed receiving mode through review and blocked apply', () => {
  const { inspect, run, home } = installation({ JOBBER_HINDSIGHT_MODE: 'external' });
  assert.equal(run(setupArgs).status, 0);
  const path = join(home, 'config.json');
  const saved = JSON.parse(readFileSync(path, 'utf8'));
  const id = 'telegram:work';
  for (const [before, mode] of [['poll', 'webhook'], ['webhook', 'poll'], [undefined, 'poll']]) {
    saved.connections = [{ id, channel: 'telegram', ...(before && { telegram: { mode: before } }) }];
    writeFileSync(path, JSON.stringify(saved));
    const [bot] = inspect('--repair', id, '--telegram-' + mode, id).connections;
    assert.equal(bot.mode, mode);
    const flags = bot.next.match(/Keep (.+) in your review/)[1].split(' ');
    for (const review of [inspect(...flags), inspect(...flags, '--apply')]) {
      assert.deepEqual(review.repairing, [id]);
      assert.equal(review.connections[0].mode, mode);
      assert.equal(review.connections[0].credentials.length, mode === 'poll' ? 1 : 3);
      assert.deepEqual(review.completed, []);
    }
    assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), saved);
  }
});

function saveManagedAddress(home, url) {
  const { run } = installation({ JOBBER_HOME: home, JOBBER_HINDSIGHT_MODE: 'external' });
  assert.equal(run(setupArgs).status, 0);
  const path = join(home, 'config.json');
  const saved = JSON.parse(readFileSync(path, 'utf8'));
  saved.hindsight = { mode: 'managed', url };
  writeFileSync(path, JSON.stringify(saved));
  return saved;
}

test('setup and config resolve a saved managed origin with a trailing slash', () => {
  const url = 'http://127.0.0.1:8889';
  const { home, run, inspect } = installation();
  const path = join(home, 'config.json');
  const saved = saveManagedAddress(home, url + '/');
  assert.equal(inspect('--memory-url', url + '/').memory.origin, url);
  const config = run(['config']);
  assert.equal(config.status, 0, config.stderr);
  assert.equal(JSON.parse(config.stdout).requested.hindsight.url, url);
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), saved);
  const override = installation({ HINDSIGHT_API_URL: url + '/' });
  assert.equal(override.inspect('--memory-url', url).memory.origin, url);
  const changed = override.run(['setup', '--json', '--memory-url', 'http://127.0.0.1:8888']);
  assert.match(JSON.parse(changed.stdout).next, /HINDSIGHT_API_URL overrides/);
  const query = run(['setup', '--json', '--memory-url', url + '/?x=1']);
  assert.match(JSON.parse(query.stdout).next, /without credentials, query or fragment/);
});

test('setup requires a fixed managed port before preparation and can repair an old selection', () => {
  const { home, run, inspect } = installation();
  const url = 'http://127.0.0.1:0';
  const path = join(home, 'config.json');
  const flags = ['--memory', 'managed', '--memory-url', url];
  for (const args of [flags, [...flags, '--apply']]) {
    const result = run(['setup', '--json', ...args, ...setupArgs.slice(1), '--channel', 'terminal']);
    assert.equal(result.status, 1);
    const review = JSON.parse(result.stdout);
    assert.match(review.next, /fixed port.*--memory-url http:\/\/127\.0\.0\.1:8888/);
    assert.deepEqual(review.completed, []);
    assert.equal(existsSync(path), false);
  }
  saveManagedAddress(home, url);
  assert.match(JSON.parse(run(['setup', '--json']).stdout).next, /fixed port/);
  assert.match(run(['config']).stderr, /fixed port/);
  const repaired = 'http://127.0.0.1:8889';
  assert.equal(inspect('--memory-url', repaired).memory.origin, repaired);
});

test('setup checks the managed address before saving and resets a previous external URL on a switch', () => {
  const remote = 'https://api.hindsight.vectorize.io';
  const { inspect, run, home } = installation();
  const rejected = run(['setup', '--json', '--memory', 'managed', '--memory-url', remote, '--apply']);
  assert.equal(rejected.status, 1);
  const result = JSON.parse(rejected.stdout);
  assert.match(result.next, /--memory managed --memory-url http:\/\/127\.0\.0\.1:8888/);
  assert.match(result.next, /--memory external/);
  assert.deepEqual(result.completed, []);
  assert.equal(existsSync(join(home, 'config.json')), false);
  const overridden = installation({ HINDSIGHT_API_URL: remote });
  const invalid = overridden.run(['setup', '--json']);
  assert.equal(invalid.status, 1);
  assert.match(JSON.parse(invalid.stdout).next, /HINDSIGHT_API_URL/);
  assert.equal(overridden.inspect('--memory', 'external').memory.origin, remote);
  const path = join(home, 'config.json');
  const previous = { hindsight: { mode: 'external', url: remote } };
  writeFileSync(path, JSON.stringify(previous));
  assert.equal(inspect().memory.origin, remote);
  assert.equal(inspect('--memory', 'managed').memory.origin, 'http://127.0.0.1:8888');
  const local = 'http://127.0.0.1:8889';
  assert.equal(inspect('--memory', 'managed', '--memory-url', local).memory.origin, local);
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), previous);
  writeFileSync(path, JSON.stringify({ hindsight: { mode: 'managed', url: local } }));
  assert.equal(inspect('--memory', 'managed').memory.origin, local);
});

test('custom direct recovery keeps credentials with the original endpoint', () => {
  for (const [provider, model] of [['openai', main.model], ['anthropic', 'claude-sonnet-5']]) {
    const base = provider.toUpperCase() + '_BASE_URL';
    const key = provider.toUpperCase() + '_API_KEY';
    const url = 'http://localhost:11434/v1';
    const flags = ['--provider', provider, '--model', model, '--channel', 'terminal', '--memory', 'external'];
    const shell = installation({ [base]: url });
    const review = shell.inspect(...flags);
    assert.deepEqual(review.manualInputs, [key]);
    assert.ok(review.next.includes(base) && review.next.includes(key));
    assert.match(review.next, /same private environment/);
    assert.doesNotMatch(review.next, /--credential|localhost/);
    const write = shell.run(['setup', '--credential', key, '--stdin'], '');
    assert.match(write.stderr, /same private environment/);
    assert.equal(existsSync(join(shell.home, '.env')), false);
    const file = installation();
    writeFileSync(join(file.home, '.env'), base + '=' + url + '\n', { mode: 0o600 });
    const prompt = file.inspect(...flags);
    if (!prompt.services.issue) assert.ok(prompt.next.endsWith('--credential ' + key));
    assert.deepEqual(prompt.endpoints, [base]);
  }
  const quick = installation({ OPENAI_BASE_URL: 'http://localhost:11434/v1', JOBBER_QUICK_MODEL: main.model });
  const review = quick.inspect('--provider', 'chatgpt', '--model', 'gpt-6-luna-fast', '--memory', 'external');
  assert.deepEqual(review.manualInputs, ['OPENAI_API_KEY']);
});

test('managed memory directs operation overrides and shell generation keys to their source',
  { skip: !process.env.JOBBER_HINDSIGHT_PYTHON }, () => {
    const env = { JOBBER_HINDSIGHT_PYTHON: process.env.JOBBER_HINDSIGHT_PYTHON };
    const flags = ['--provider', 'chatgpt', '--model', 'gpt-6-luna-fast', '--channel', 'terminal'];
    const retain = 'HINDSIGHT_API_RETAIN_LLM_API_KEY';
    const operation = installation({ ...env, HINDSIGHT_API_RETAIN_LLM_PROVIDER: 'anthropic' });
    const view = operation.inspect(...flags);
    assert.deepEqual(view.manualInputs, [retain]);
    assert.match(view.next, /HINDSIGHT_API_RETAIN_LLM_API_KEY.*shell/);
    assert.doesNotMatch(view.next, /--credential/);
    assert.match(operation.run(['setup', '--credential', retain, '--stdin'], '').stderr, /private environment/);
    const file = installation(env);
    writeFileSync(join(file.home, '.env'), 'HINDSIGHT_API_RETAIN_LLM_PROVIDER=anthropic\n', { mode: 0o600 });
    assert.match(file.inspect(...flags).next, /HINDSIGHT_API_RETAIN_LLM_API_KEY.*\.env/);
    const dedicated = 'HINDSIGHT_API_LLM_API_KEY';
    const custom = installation({ ...env, HINDSIGHT_API_LLM_BASE_URL: 'http://localhost:11434/v1' });
    const review = custom.inspect(...flags, '--memory-provider', 'openai');
    assert.deepEqual(review.manualInputs, [dedicated]);
    assert.match(review.next, /HINDSIGHT_API_LLM_API_KEY.*shell/);
    assert.match(custom.run(['setup', '--credential', dedicated, '--stdin'], '').stderr, /shell/);
    assert.equal(existsSync(join(custom.home, '.env')), false);
  });

test('stopped status separates memory authorization and generation from service configuration',
  { skip: !process.env.JOBBER_HINDSIGHT_PYTHON }, () => {
    const { run, home } = installation({ JOBBER_HINDSIGHT_PYTHON: process.env.JOBBER_HINDSIGHT_PYTHON,
      HINDSIGHT_API_LLM_PROVIDER: 'chatgpt' });
    assert.equal(run(setupArgs).status, 0);
    const result = run(['status']);
    assert.equal(result.status, 0, result.stderr);
    const { state, memoryReadiness } = JSON.parse(result.stdout);
    assert.equal(state, 'stopped');
    assert.equal(memoryReadiness.source, 'settings');
    assert.equal(memoryReadiness.authorization, 'unverified');
    assert.equal(memoryReadiness.generation, 'unverified');
    assert.match(memoryReadiness.next, /npm run setup -- --memory-login/);
    assert.equal(existsSync(join(home, 'runtime.json')), false);
    const external = installation({ JOBBER_HOME: home, JOBBER_HINDSIGHT_MODE: 'external' });
    const remote = JSON.parse(external.run(['status']).stdout).memoryReadiness;
    assert.match(remote.next, /operator/);
    assert.doesNotMatch(remote.next, /--memory-login/);
  });

test('assisted review reports the next inputs without installing, writing or choosing a model', () => {
  const { home, inspect } = installation();
  assert.deepEqual(inspect().missing, ['provider', 'model']);
  const review = inspect(...setupArgs.slice(1), '--channel', 'terminal');
  assert.deepEqual(review.models.main, main);
  assert.deepEqual(review.models.quick, main);
  assert.deepEqual(review.models.deep, main);
  assert.deepEqual(review.missing, ['OPENAI_API_KEY', 'AGENT_DATA_API_KEY']);
  assert.equal(review.channel, 'terminal');
  assert.equal(review.memory.mode, 'managed');
  assert.equal(review.runtime, 'stopped');
  assert.equal(existsSync(join(home, 'config.json')), false);
  assert.equal(existsSync(join(home, '.env')), false);
});

test('a custom Agent Data connection needs explicit confirmation before using a private key', { skip: !hasUv }, () => {
  const { inspect, run, home } = installation({ AGENT_DATA_BASE_URL: 'http://127.0.0.1:3000', OPENAI_API_KEY: 'local text' });
  const result = run(['setup', '--credential', 'AGENT_DATA_API_KEY', '--stdin'], 'local text');
  assert.equal(result.status, 0, result.stderr);
  const flags = [...setupArgs.slice(1), '--channel', 'terminal', '--apply'];
  const review = inspect(...flags);
  assert.equal(review.status, 'needs-confirmation');
  assert.match(review.next, /AGENT_DATA_BASE_URL/);
  assert.equal(existsSync(join(home, 'config.json')), false);
  assert.equal(inspect(...flags, '--accept-endpoints').status, 'needs-install');
});

test('iMessage review requires private owner details before enrollment', () => {
  const { inspect, home } = installation();
  const result = inspect(...setupArgs.slice(1), '--channel', 'imessage');
  assert.deepEqual(result.missing, ['OPENAI_API_KEY', 'AGENT_DATA_API_KEY']);
  assert.deepEqual(result.enrollment.missing, ['LINQ_API_KEY', 'JOBBER_LINQ_OWNER_PHONE']);
  assert.ok(result.notices.some(line => line.includes('direct chat participants')));
  assert.equal(existsSync(join(home, 'linq-enrollment.json')), false);
});

test('starting an unfinished setup reports the missing steps without launching anything', () => {
  const { inspect, home } = installation();
  const report = inspect('--start');
  assert.equal(report.status, 'needs-input');
  assert.deepEqual(report.missing, ['provider', 'model']);
  assert.equal(report.runtime, 'stopped');
  assert.equal(existsSync(join(home, 'runtime.json')), false);
});

test('missing software needs explicit installation consent and supports resuming from saved choices', { skip: !hasUv }, () => {
  const env = { OPENAI_API_KEY: 'local input', AGENT_DATA_API_KEY: 'local input' };
  const { inspect, home } = installation(env);
  const saved = inspect(...setupArgs.slice(1), '--channel', 'terminal', '--apply');
  assert.equal(saved.status, 'needs-install');
  assert.equal(saved.next.split('\n').at(-1), 'npm run --silent setup -- --json --apply --install');
  assert.deepEqual(inspect().models.main, main);
  assert.equal(existsSync(join(home, 'hindsight')), false);
  assert.ok(!readFileSync(join(home, '.env'), 'utf8').includes('local input'));
});

test('a missing Python is the first actionable issue for an unavailable custom environment', () => {
  const root = mkdtempSync(join(tmpdir(), 'jobber-missing-'));
  const { inspect } = installation({ JOBBER_HINDSIGHT_PYTHON: join(root, 'bin', 'python') });
  assert.match(inspect().services.issue, /no usable Python/);
});

test('service preparation names the missing process inspection tool', { skip: !hasUv }, () => {
  const tools = mkdtempSync(join(tmpdir(), 'jobber-no-ps-'));
  const uv = spawnSync('bash', ['-c', 'type -P uv'], { encoding: 'utf8' }).stdout.trim();
  symlinkSync(uv, join(tools, 'uv'));
  const { inspect } = installation({ PATH: tools });
  assert.match(inspect().services.issue, /ps /);
});

test('a missing uv is a private download choice and review installs nothing', () => {
  const tools = mkdtempSync(join(tmpdir(), 'jobber-tools-'));
  for (const name of ['ps', 'bash', 'shasum', 'sha256sum', 'curl', 'tar', 'sw_vers', 'uname', 'getconf']) {
    const path = spawnSync('bash', ['-c', 'type -P "$1"', 'bash', name], { encoding: 'utf8' }).stdout.trim();
    if (path) symlinkSync(path, join(tools, name));
  }
  const { inspect, home } = installation({ PATH: tools });
  const review = inspect(...setupArgs.slice(1), '--channel', 'terminal', '--memory', 'external');
  assert.match(review.downloads[0], /private uv/i);
  assert.equal(review.services.issue, undefined);
  assert.equal(existsSync(join(home, 'uv')), false);
  assert.equal(existsSync(join(home, 'hindsight')), false);
});

test('apply saves an approved selection, resumes without new choices and leaves review overrides alone',
  { skip: !hasUv || !process.env.JOBBER_HINDSIGHT_PYTHON }, () => {
    const { inspect, run, home } = installation({ JOBBER_HINDSIGHT_PYTHON: process.env.JOBBER_HINDSIGHT_PYTHON });
    const flags = [...setupArgs.slice(1), '--channel', 'terminal', '--timezone', 'America/New_York'];
    const pending = inspect(...flags, '--apply');
    assert.equal(pending.status, 'needs-input');
    assert.equal(existsSync(join(home, 'config.json')), false);
    for (const name of pending.missing) {
      const submit = run(['setup', '--credential', name, '--stdin'], 'private text for local setup only');
      assert.equal(submit.status, 0, submit.stderr);
    }
    const prepared = inspect(...flags, '--apply');
    assert.equal(prepared.status, 'prepared');
    assert.equal(prepared.runtime, 'stopped');
    assert.match(prepared.next, /--start/);
    const review = run(['models', 'set', '--role', 'deep', '--provider', main.provider, '--model', main.model, '--reasoning', 'low']);
    assert.equal(review.status, 0, review.stderr);
    const result = inspect('--apply');
    assert.deepEqual(result.models.main, main);
    assert.equal(result.models.deep.reasoning, 'low');
    assert.equal(result.channel, 'terminal');
    assert.equal(result.timezone, 'America/New_York');
    assert.equal(result.memory.model, prepared.memory.model);
    assert.deepEqual(result.services.install, []);
    const config = JSON.parse(run(['config']).stdout);
    assert.equal(config.requested.hindsight.model, result.memory.model);
    assert.equal(config.credentials.AGENT_DATA_API_KEY, true);
  });

test('review distinguishes a missing service from the selected installed environment', () => {
  const flags = [...setupArgs.slice(1), '--channel', 'terminal'];
  const { inspect } = installation();
  const fresh = inspect(...flags);
  assert.deepEqual(fresh.services.install.slice(-2), ['hindsight-api==1.3.1', 'pg0-embedded==0.18.1']);
  const remote = inspect(...flags, '--memory', 'external', '--memory-url', 'http://127.0.0.1:8888');
  assert.equal(remote.memory.mode, 'external');
  assert.equal(remote.services.install.at(-1), 'pg0-embedded==0.18.1');
  assert.equal(remote.services.install.some(pkg => pkg.startsWith('hindsight-api')), false);
});

test('installed managed memory supplies its own model to the review', { skip: !hasUv || !process.env.JOBBER_HINDSIGHT_PYTHON }, () => {
  const { inspect } = installation({ JOBBER_HINDSIGHT_PYTHON: process.env.JOBBER_HINDSIGHT_PYTHON });
  const result = inspect(...setupArgs.slice(1), '--channel', 'terminal');
  assert.deepEqual(result.services.install, []);
  assert.equal(result.memory.provider, main.provider);
  assert.ok(result.memory.model);
  assert.equal(result.services.packages['hindsight-api'], '1.3.1');
  assert.equal(result.services.pg0, 'pg0 0.18.1');
  const external = installation({ PG0_EXECUTABLE: result.services.binary, JOBBER_HINDSIGHT_MODE: 'external' }).inspect();
  assert.equal(external.services.pg0, 'pg0 0.18.1');
  assert.equal(external.services.uv, undefined);
  assert.equal(external.services.python, undefined);
  assert.deepEqual(external.downloads, []);
});

test('private entry preserves literal keys, existing comments and shell overrides without emitting a value', () => {
  const { home, inspect, run } = installation();
  const file = join(home, '.env');
  const phrase = '  setup # literal $value "quoted" \\n  ';
  const entry = ['setup', '--credential', 'OPENAI_API_KEY', '--stdin'];
  const result = run(entry, phrase + '\r\n');
  assert.equal(result.status, 0, result.stderr);
  assert.ok(!(result.stdout + result.stderr).includes('literal'));
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(parseEnv(readFileSync(file, 'utf8')).OPENAI_API_KEY, phrase);
  assert.equal(inspect(...setupArgs.slice(1)).credentials.OPENAI_API_KEY, 'file');
  const before = '# existing\r\nOTHER="leave this text"\r\nOPENAI_API_KEY=value # account\r\n';
  writeFileSync(file, before);
  assert.notEqual(run(entry, phrase).status, 0);
  assert.equal(readFileSync(file, 'utf8'), before);
  const replaced = run([...entry, '--replace'], phrase);
  assert.equal(replaced.status, 0, replaced.stderr);
  const after = readFileSync(file, 'utf8');
  assert.ok(after.startsWith('# existing\r\nOTHER="leave this text"\r\n'));
  assert.ok(after.endsWith(' # account\r\n'));
  assert.equal(parseEnv(after).OPENAI_API_KEY, phrase);
  assert.notEqual(run([...entry, '--replace'], '\n').status, 0);
  assert.equal(readFileSync(file, 'utf8'), after);
  const overridden = installation({ OPENAI_API_KEY: phrase });
  assert.equal(overridden.inspect(...setupArgs.slice(1)).credentials.OPENAI_API_KEY, 'environment');
  assert.notEqual(overridden.run([...entry, '--replace'], phrase).status, 0);
  assert.equal(existsSync(join(overridden.home, '.env')), false);
});

test('stopping before setup leaves a new home usable for private setup', () => {
  const home = join(mkdtempSync(join(tmpdir(), 'jobber-stop-')), 'first-run');
  const { run, inspect } = installation({ JOBBER_HOME: home });
  assert.equal(run(['stop']).status, 0);
  assert.deepEqual(inspect().missing, ['provider', 'model']);
});

test('an empty optional Linq line cannot trap enrollment in a correction loop', () => {
  const { inspect } = installation({ LINQ_API_KEY: 'local input', JOBBER_LINQ_OWNER_PHONE: '+12025550123', JOBBER_LINQ_LINE: '' });
  const result = inspect(...setupArgs.slice(1), '--channel', 'imessage');
  assert.deepEqual(result.enrollment.missing, []);
  assert.ok(!result.missing.includes('JOBBER_LINQ_LINE'));
});

test('review names managed generation routes without exposing their URLs or preparing an unapproved destination',
  { skip: !hasUv || !process.env.JOBBER_HINDSIGHT_PYTHON }, () => {
    const { inspect, home } = installation({
      JOBBER_HINDSIGHT_PYTHON: process.env.JOBBER_HINDSIGHT_PYTHON,
      HINDSIGHT_API_LLM_BASE_URL: 'http://127.0.0.1:9999/v1', HINDSIGHT_API_LLM_MODEL: main.model,
      OPENAI_API_KEY: 'local input', AGENT_DATA_API_KEY: 'local input', HINDSIGHT_API_LLM_API_KEY: 'local input',
    });
    const result = inspect(...setupArgs.slice(1), '--channel', 'terminal', '--apply');
    assert.deepEqual(result.endpoints, ['HINDSIGHT_API_LLM_BASE_URL']);
    assert.doesNotMatch(JSON.stringify(result), /9999|local input/);
    assert.equal(result.status, 'needs-confirmation');
    assert.equal(existsSync(join(home, 'config.json')), false);
  });

test('review surfaces operation and member bases and isolates chat-only SDK bases from Hindsight', () => {
  const { inspect } = installation({
    ANTHROPIC_BASE_URL: 'http://127.0.0.1:9999',
    HINDSIGHT_API_RETAIN_LLM_BASE_URL: 'http://127.0.0.1:9998',
    HINDSIGHT_API_LLM_1_PROVIDER: 'openai',
    HINDSIGHT_API_LLM_1_BASE_URL: 'http://127.0.0.1:9997',
  });
  const flags = [...setupArgs.slice(1), '--channel', 'terminal'];
  assert.deepEqual(inspect(...flags, '--memory-provider', 'anthropic').endpoints,
    ['HINDSIGHT_API_RETAIN_LLM_BASE_URL', 'HINDSIGHT_API_LLM_1_BASE_URL']);
  assert.deepEqual(inspect(...flags, '--memory', 'external').endpoints, []);
});

test('both new and named connections appear together before choosing a model or granting access', () => {
  const { home, inspect } = installation();
  const review = inspect('--channel', 'terminal', '--channel', 'imessage', '--channel', 'telegram',
    '--channel', 'mcp:claude', '--channel', 'mcp:codex', '--channel', 'a2a');
  assert.deepEqual(review.choices.map(item => item.channel), ['terminal', 'linq', 'telegram', 'mcp', 'a2a']);
  assert.deepEqual(review.connections.map(item => item.id), ['terminal', 'linq', 'telegram', 'mcp:claude', 'mcp:codex', 'a2a']);
  for (const entry of review.connections) assert.ok(entry.conversation && entry.delivery && entry.next);
  assert.match(review.notices.join(' '), /outside.*workspace/);
  assert.match(review.notices.join(' '), /install.*access/i);
  assert.deepEqual(review.destinations, []);
  assert.equal(existsSync(join(home, 'config.json')), false);
});

test('assistant setup separates private registration, conversation ownership and delivery', () => {
  const { inspect } = installation();
  const view = inspect('--channel', 'mcp:work', '--channel', 'a2a:home');
  for (const caller of view.connections) {
    assert.equal(caller.delivery, 'not established');
    assert.equal(caller.url, undefined);
    assert.match(caller.next, /npm run status/);
  }
  assert.match(view.connections[0].next, /Streamable HTTP/);
  assert.match(view.connections[1].next, /A2A 1.0/);
  assert.match(view.notices.join(' '), /approvals/);
});

test('setup preserves connection IDs across add, repeat, repair and targeted removal', { skip: !hasUv }, () => {
  const { inspect, run, home } = installation({ OPENAI_API_KEY: 'local input', AGENT_DATA_API_KEY: 'local input' });
  const ids = view => view.connections.map(item => item.id);
  const flags = [...setupArgs.slice(1), '--channel', 'terminal', '--channel', 'mcp:work'];
  assert.equal(inspect(...flags, '--apply').status, 'needs-install');
  assert.deepEqual(ids(inspect()), ['terminal', 'mcp:work']);
  const more = ['--channel', 'mcp:work', '--channel', 'mcp:home', '--apply'];
  inspect(...more);
  inspect(...more);
  assert.deepEqual(ids(inspect('--repair', 'mcp:home', '--apply')), ['terminal', 'mcp:work', 'mcp:home']);
  const before = readFileSync(join(home, 'config.json'), 'utf8');
  assert.deepEqual(ids(inspect('--remove', 'mcp:work')), ['terminal', 'mcp:home']);
  assert.equal(readFileSync(join(home, 'config.json'), 'utf8'), before);
  inspect('--remove', 'mcp:work', '--apply');
  assert.deepEqual(ids(inspect()), ['terminal', 'mcp:home']);
  assert.deepEqual(ids(JSON.parse(run(['config']).stdout).requested), ['terminal', 'mcp:home']);
  assert.deepEqual(ids(JSON.parse(run(['status']).stdout)), ['terminal', 'mcp:home']);
});

test('removing the historical destination preserves its task reference and other private receivers', { skip: !hasUv }, () => {
  const { inspect, run, home } = installation({ OPENAI_API_KEY: 'local input', AGENT_DATA_API_KEY: 'local input' });
  assert.equal(inspect(...setupArgs.slice(1), '--channel', 'terminal', '--apply').status, 'needs-install');
  const path = join(home, 'config.json');
  const config = JSON.parse(readFileSync(path, 'utf8'));
  // Owner-entered settings only. No agent account, credentials or subscription.
  config.setupChannel = 'terminal';
  config.notifications.destination = { kind: 'mcp-events', destinationId: 'private-events-name' };
  config.notifications.destinations = [
    { kind: 'mcp-events', destinationId: 'private-events-name', connectionId: 'mcp:work' },
    { kind: 'hermes', webhookUrl: 'http://127.0.0.1:8080/webhooks/private-route',
      platform: 'telegram', chatId: 'private-address', secretEnv: 'PRIVATE_HERMES_KEY' },
  ];
  writeFileSync(path, JSON.stringify(config));
  const view = inspect('--channel', 'mcp:work');
  assert.doesNotMatch(JSON.stringify(view), /private-(events-name|route|address)/);
  assert.equal(new Set(view.destinations.map(item => item.destination_ref)).size, 3);
  assert.match(view.destinations.find(item => item.kind === 'hermes').next, /PRIVATE_HERMES_KEY/);
  const old = view.destinations.find(item => item.legacy).destination_ref;
  const retained = view.destinations.filter(item => !item.legacy);
  inspect('--channel', 'mcp:work', '--remove-destination', old, '--apply');
  assert.deepEqual(inspect().destinations, retained);
  const current = JSON.parse(run(['config']).stdout).requested.notifications;
  assert.equal(current.destination, null);
  assert.equal(current.legacyRef, old);
  assert.deepEqual(current.destinations, config.notifications.destinations);
});

test('private receiver preparation selects the requested instance and leaves its sibling untouched', () => {
  const { home, run, inspect } = installation({ JOBBER_HINDSIGHT_MODE: 'external' });
  assert.equal(run(setupArgs).status, 0);
  const file = join(home, 'config.json');
  const config = JSON.parse(readFileSync(file, 'utf8'));
  config.notifications.destinations = ['mcp:work', 'mcp:personal'].map(connectionId =>
    ({ kind: 'mcp-events', destinationId: 'owner-selected', connectionId }));
  writeFileSync(file, JSON.stringify(config));
  const setup = (...args) => spawnSync(process.execPath, ['scripts/setup-events.mjs', ...args],
    { env: { HOME: home, JOBBER_HOME: home, PATH: process.env.PATH }, encoding: 'utf8' });
  assert.notEqual(setup().status, 0);
  for (const { destination_ref, connectionId } of inspect().destinations) {
    const result = setup('--destination', destination_ref);
    assert.equal(result.status, 0, result.stderr);
    const path = join(home, 'mcp-events-' + destination_ref.slice('destination:'.length) + '.json');
    const entry = JSON.parse(readFileSync(path, 'utf8'));
    assert.deepEqual(entry.args.slice(-2), ['--connection', connectionId]);
    assert.equal(statSync(path).mode & 0o777, 0o600);
  }
  assert.equal(existsSync(join(home, 'runtime.json')), false);
});

test('a pending phone connection does not block saving or reviewing a second channel', { skip: !hasUv }, () => {
  const { inspect, home } = installation({ OPENAI_API_KEY: 'local input', AGENT_DATA_API_KEY: 'local input' });
  const setup = inspect(...setupArgs.slice(1), '--channel', 'terminal', '--channel', 'linq', '--apply');
  assert.equal(setup.status, 'needs-install');
  const next = inspect('--channel', 'mcp:work', '--apply');
  assert.equal(next.status, 'needs-install');
  assert.deepEqual(inspect().connections.map(item => item.id), ['terminal', 'linq', 'mcp:work']);
  assert.match(inspect().connections.find(item => item.id === 'linq').next, /LINQ_API_KEY/);
  assert.equal(existsSync(join(home, 'linq-enrollment.json')), false);
});

test('independent Linq withdrawal and restoration by name preserve other connections', { skip: !hasUv }, () => {
  const { run, home, inspect } = installation({ OPENAI_API_KEY: 'local input', AGENT_DATA_API_KEY: 'local input' });
  inspect(...setupArgs.slice(1), '--channel', 'linq:work', '--channel', 'linq:home', '--apply');
  const path = join(home, 'config.json');
  const saved = () => JSON.parse(readFileSync(path));
  const before = saved();
  const withdraw = ['--withdraw-updates', 'linq:work'];
  const review = inspect(...withdraw);
  assert.match(review.notices.join(' '), /linq:work.*all chats/);
  assert.equal(review.connections[0].delivery, 'off');
  assert.equal(review.phones.every(item => !item.preparing), true);
  assert.deepEqual(saved(), before);
  inspect(...withdraw, '--apply');
  const off = structuredClone(before);
  off.connections[0].updates = false;
  assert.deepEqual(saved(), off);
  assert.equal(inspect().connections[0].delivery, 'off');
  assert.equal(JSON.parse(run(['status']).stdout).connections[0].delivery, 'off');
  inspect('--repair', 'linq:work', '--apply');
  assert.deepEqual(saved(), off);
  for (const invalid of [['--restore-updates', 'linq:unknown'], [...withdraw, '--restore-updates', 'linq:work']])
    assert.equal(run(['setup', '--json', ...invalid, '--apply']).status, 1);
  assert.deepEqual(saved(), off);
  const restore = ['--restore-updates', 'linq:work'];
  assert.match(inspect(...restore).notices.join(' '), /pending.*resume/i);
  inspect(...restore, '--apply');
  assert.deepEqual(saved(), before);
});

test('ambiguous Linq references cannot withdraw a line or widen legacy delivery', { skip: !hasUv }, () => {
  const { run, home, inspect } = installation({ OPENAI_API_KEY: 'local input', AGENT_DATA_API_KEY: 'local input' });
  inspect(...setupArgs.slice(1), '--channel', 'terminal', '--apply');
  const path = join(home, 'config.json');
  const config = JSON.parse(readFileSync(path));
  // Ordinary private input from the legacy manual setup and repair cases.
  config.linq = { ownerId: 'setup-owner', line: '+15555550101' };
  const [destination, other] = ['first', 'second'].map(chatId => ({ kind: 'linq', ...config.linq, chatId }));
  config.notifications = { ...config.notifications, destination, destinations: [other] };
  writeFileSync(path, JSON.stringify(config));
  const ref = inspect().destinations[0].destination_ref;
  const attempt = run(['setup', '--json', '--remove-destination', ref, '--apply']);
  assert.equal(attempt.status, 1);
  assert.match(JSON.parse(attempt.stdout).next, /--withdraw-updates/);
  assert.deepEqual(JSON.parse(readFileSync(path)), config);
  inspect('--withdraw-updates', 'linq', '--apply');
  const off = inspect();
  assert.equal(off.destinations.every(item => item.delivery === 'off'), true);
  const saved = JSON.parse(readFileSync(path));
  assert.deepEqual(saved.linq, config.linq);
  assert.deepEqual(saved.notifications, { ...config.notifications, legacyRef: ref });
  inspect('--restore-updates', 'linq', '--apply');
  assert.deepEqual(JSON.parse(readFileSync(path)).notifications, saved.notifications);
});

test('each additional Linq line gets a private setup step and can reuse the account key', () => {
  const { inspect, run, home } = installation({ LINQ_API_KEY: 'private account input' });
  const args = [...setupArgs.slice(1), '--channel', 'linq', '--channel', 'linq:work'];
  const first = inspect(...args);
  assert.deepEqual(first.phones.map(item => item.id), ['linq', 'linq:work']);
  assert.deepEqual(first.phones.map(item => item.missing), [['JOBBER_LINQ_OWNER_PHONE'], ['JOBBER_LINQ_OWNER_PHONE_work']]);
  assert.ok(!first.notices.join(' ').includes('direct message history'));
  assert.ok(first.notices.some(item => item.includes('reaction')));
  const phone = '+12025550123';
  assert.equal(run(['setup', '--credential', 'JOBBER_LINQ_OWNER_PHONE_work', '--stdin'], phone).status, 0);
  const second = inspect(...args, '--channel', 'telegram:work', '--telegram-poll', 'telegram:work');
  assert.deepEqual(second.phones[1].missing, []);
  assert.equal(second.connections.find(item => item.id === 'telegram:work').mode, 'poll');
  assert.equal(second.credentials.JOBBER_TELEGRAM_WORK_BOT_TOKEN, 'missing');
  assert.equal(second.credentials.JOBBER_LINQ_OWNER_PHONE_work, 'file');
  assert.ok(!JSON.stringify(second).includes(phone));
  assert.ok(!JSON.stringify(second).includes('private account input'));
  assert.equal(existsSync(join(home, 'config.json')), false);
});

test('Telegram setup distinguishes dedicated polling from an existing webhook without contacting either bot', () => {
  const { inspect, run, home } = installation();
  const conflict = run(['setup', '--json', '--channel', 'telegram', '--telegram-poll', 'telegram', '--telegram-webhook', 'telegram']);
  assert.equal(conflict.status, 1);
  assert.match(JSON.parse(conflict.stdout).next, /exactly one receiving mode/);
  const unselected = run(['setup', '--json', '--channel', 'terminal', '--telegram-webhook', 'telegram']);
  assert.equal(unselected.status, 1);
  assert.match(JSON.parse(unselected.stdout).next, /exactly one receiving mode/);
  const view = inspect(...setupArgs.slice(1), '--channel', 'telegram', '--channel', 'telegram:work',
    '--telegram-poll', 'telegram', '--telegram-webhook', 'telegram:work');
  assert.deepEqual(view.connections.map(item => [item.id, item.mode, item.delivery]), [
    ['telegram', 'poll', 'not established'], ['telegram:work', 'webhook', 'not established'],
  ]);
  assert.match(view.connections[0].next, /JOBBER_TELEGRAM_BOT_TOKEN/);
  assert.match(view.connections[1].next, /JOBBER_TELEGRAM_WORK_WEBHOOK_SECRET/);
  assert.ok(view.notices.some(item => item.includes('another poller')));
  assert.equal(existsSync(join(home, 'config.json')), false);
});

test('a nested Telegram repair survives a fresh review and repeating it writes nothing', { skip: !hasUv }, async t => {
  const { home, inspect } = installation({ JOBBER_HINDSIGHT_MODE: 'external', OPENAI_API_KEY: 'local input', AGENT_DATA_API_KEY: 'local input' });
  const before = inspect(...setupArgs.slice(1), '--channel', 'terminal', '--channel', 'telegram:work',
    '--telegram-poll', 'telegram:work', '--apply');
  const previous = process.env.JOBBER_HOME;
  process.env.JOBBER_HOME = home;
  t.after(() => { if (previous === undefined) delete process.env.JOBBER_HOME; else process.env.JOBBER_HOME = previous; });
  const { updateSettings } = await import('../models/settings.mjs');
  const repair = () => updateSettings(saved => {
    Object.assign(saved.connections.find(item => item.id === 'telegram:work').telegram, { mode: 'webhook' });
    return saved;
  });
  assert.equal(repair().status, 'saved');
  const after = inspect();
  assert.equal(after.connections.find(item => item.id === 'telegram:work').mode, 'webhook');
  assert.deepEqual(after.connections[0], before.connections[0]);
  assert.deepEqual(after.models, before.models);
  assert.equal(repair().status, 'unchanged');
});

test('saving a Telegram choice leaves other connections usable and pairing out of JSON', { skip: !hasUv }, () => {
  const { inspect, run } = installation({ JOBBER_HINDSIGHT_MODE: 'external', OPENAI_API_KEY: 'local input', AGENT_DATA_API_KEY: 'local input' });
  const first = inspect(...setupArgs.slice(1), '--channel', 'terminal', '--channel', 'telegram:work',
    '--telegram-webhook', 'telegram:work', '--apply');
  assert.ok(first.completed.includes('settings'));
  const entry = inspect('--repair', 'telegram:work', '--apply').connections.find(item => item.id === 'telegram:work');
  assert.equal(entry.mode, 'webhook');
  const text = 'private local input';
  const credential = run(['setup', '--credential', 'JOBBER_TELEGRAM_WORK_WEBHOOK_SECRET', '--stdin'], text);
  assert.equal(credential.status, 0, credential.stderr);
  assert.equal(inspect().credentials.JOBBER_TELEGRAM_WORK_WEBHOOK_SECRET, 'file');
  assert.ok(!JSON.stringify(inspect()).includes(text));
  const pair = run(['setup', '--json', '--pair', 'telegram:work']);
  assert.equal(JSON.parse(pair.stdout).status, 'blocked');
  assert.match(JSON.parse(pair.stdout).next, /private terminal/);
  assert.deepEqual(inspect('--remove', 'telegram:work', '--apply').connections.map(item => item.id), ['terminal']);
});

test('an invalid Telegram credential cannot enroll a bot or block the terminal', { skip: !hasUv }, () => {
  const text = 'incomplete private input';
  const { inspect, run } = installation({ JOBBER_HINDSIGHT_MODE: 'external', OPENAI_API_KEY: 'local input',
    AGENT_DATA_API_KEY: 'local input', JOBBER_TELEGRAM_BOT_TOKEN: text });
  const view = inspect(...setupArgs.slice(1), '--channel', 'terminal', '--channel', 'telegram',
    '--telegram-poll', 'telegram', '--apply');
  assert.match(view.connections[1].next, /BotFather/);
  assert.ok(!JSON.stringify(view).includes(text));
  const saved = JSON.parse(run(['config']).stdout).requested.connections;
  assert.equal(saved[0].id, 'terminal');
  assert.equal(saved[1].registration, undefined);
});

test('adding Telegram to the host list cannot bypass private pairing', () => {
  const { run, home } = installation({ JOBBER_HINDSIGHT_MODE: 'external' });
  assert.equal(run(setupArgs).status, 0);
  const file = join(home, 'config.json');
  const settings = JSON.parse(readFileSync(file, 'utf8'));
  settings.notifications.destinations.push({ kind: 'telegram' });
  writeFileSync(file, JSON.stringify(settings));
  const result = run(['setup', '--json']);
  assert.equal(result.status, 1);
  assert.match(JSON.parse(result.stdout).next, /pair.*Telegram/i);
});

test('custom external memory requires separate data consent for save and launch without an API key', { skip: !hasUv }, () => {
  const { inspect, home } = installation({ OPENAI_API_KEY: 'local input', AGENT_DATA_API_KEY: 'local input' });
  const flags = [...setupArgs.slice(1), '--channel', 'terminal', '--memory', 'external',
    '--memory-url', 'http://127.0.0.1:8889', '--apply'];
  const confirm = inspect(...flags);
  assert.equal(confirm.status, 'needs-confirmation');
  assert.ok(confirm.endpoints.includes('HINDSIGHT_API_URL'));
  assert.equal(existsSync(join(home, 'config.json')), false);
  const saved = inspect(...flags, '--accept-endpoints');
  assert.equal(saved.status, 'needs-install');
  assert.deepEqual(saved.completed, ['settings']);
  assert.equal(saved.next.split('\n').at(-1), 'npm run --silent setup -- --json --apply --install --accept-endpoints');
  assert.equal(inspect('--start').status, 'needs-confirmation');
  assert.equal(existsSync(join(home, 'runtime.json')), false);
});

test('after a partial save, review preserves completed selections and names the next approved install', { skip: !hasUv }, () => {
  const { inspect, home } = installation({ OPENAI_API_KEY: 'local input', AGENT_DATA_API_KEY: 'local input' });
  const input = [...setupArgs.slice(1), '--channel', 'terminal', '--channel', 'mcp:work'];
  inspect(...input, '--apply');
  const path = join(home, 'config.json');
  const removed = inspect('--remove', 'mcp:work', '--channel', 'linq:home', '--apply');
  const before = readFileSync(path, 'utf8');
  assert.equal(removed.next.split('\n').at(-1), 'npm run --silent setup -- --json --apply --install');
  const again = inspect();
  assert.equal(again.next.split('\n').at(-1), 'npm run --silent setup -- --json --apply --install');
  assert.equal(again.runtimeSource, 'local record only');
  assert.match(again.connections[1].next, /npm run --silent setup -- --json --repair linq:home$/);
  assert.equal(again.phones[0].next, again.connections[1].next);
  assert.deepEqual(again.connections.map(entry => entry.id), ['terminal', 'linq:home']);
  assert.deepEqual(again.completed, []);
  assert.equal(readFileSync(path, 'utf8'), before);
  assert.equal(existsSync(join(home, 'runtime.json')), false);
});

test('an interrupted workspace write identifies the saved settings and resumes from them', { skip: !hasUv }, () => {
  const root = mkdtempSync(join(tmpdir(), 'jobber-recovery-'));
  const workspace = join(root, 'occupied');
  writeFileSync(workspace, 'keep this file');
  const { home, run } = installation({ JOBBER_WORKDIR: workspace, OPENAI_API_KEY: 'local input', AGENT_DATA_API_KEY: 'local input' });
  const attempt = run(['setup', '--json', ...setupArgs.slice(1), '--channel', 'terminal', '--feature', 'linq-contacts', '--apply']);
  assert.equal(attempt.status, 1);
  const failure = JSON.parse(attempt.stdout);
  assert.equal(failure.operation, 'apply');
  assert.deepEqual(failure.completed, ['settings']);
  assert.match(failure.next, /workspace/i);
  assert.equal(failure.next.split('\n').at(-1), 'npm run --silent setup -- --json --feature linq-contacts');
  assert.equal(readFileSync(workspace, 'utf8'), 'keep this file');
  const { inspect } = installation({ JOBBER_HOME: home, OPENAI_API_KEY: 'local input', AGENT_DATA_API_KEY: 'local input' });
  assert.deepEqual(inspect().models.main, main);
  assert.equal(inspect('--apply').status, 'needs-install');
  assert.ok(existsSync(join(home, 'workspace', 'notification-preferences.md')));
});

test('a saved line still explains registration, uncertain outcomes and how to verify them before launch', { skip: !hasUv }, () => {
  const { inspect } = installation({ OPENAI_API_KEY: 'local input', AGENT_DATA_API_KEY: 'local input' });
  inspect(...setupArgs.slice(1), '--channel', 'terminal', '--channel', 'linq:home', '--apply');
  const review = inspect('--start');
  assert.equal(review.status, 'needs-preparation');
  assert.match(review.notices.join(' '), /subscription/);
  assert.match(review.notices.join(' '), /receipt/);
  assert.match(review.next, /npm run --silent setup -- --json --apply --install$/);
});

test('one approval covers service and feature downloads and resumes only pending choices', { skip: !hasUv }, () => {
  const { inspect, home } = installation({ OPENAI_API_KEY: 'local input', AGENT_DATA_API_KEY: 'local input' });
  inspect(...setupArgs.slice(1), '--channel', 'terminal', '--channel', 'mcp:work', '--apply');
  const result = inspect('--remove', 'mcp:work', '--channel', 'linq:home', '--feature', 'linq-contacts', '--apply');
  assert.equal(result.status, 'needs-install');
  assert.ok(result.downloads.includes('pg0-embedded==0.18.1'));
  assert.deepEqual(result.software.map(item => item.id), ['linq']);
  assert.match(result.next, /--apply --install --feature linq-contacts$/);
  assert.doesNotMatch(result.next, /--remove|--channel/);
  assert.deepEqual(result.software[0].features.map(item => item.id), ['linq-contacts']);
  assert.deepEqual(inspect().software, []);
  assert.deepEqual(inspect('--repair', 'linq:home').software, []);
  assert.deepEqual(inspect('--remove', 'linq:home').software, []);
  assert.doesNotMatch(readFileSync(join(home, 'config.json'), 'utf8'), /linq-contacts/);
});

test('only managed built-in generation asks to install Hindsight’s local-llm extra', () => {
  const { inspect } = installation();
  const args = ['--provider', main.provider, '--model', main.model];
  const builtin = inspect(...args, '--memory-provider', 'llamacpp');
  assert.ok(builtin.downloads.includes('hindsight-api-slim[local-llm]==1.3.1'), builtin.downloads.join(', '));
  assert.ok(builtin.downloads.includes('llama-cpp-python==0.3.38'));
  assert.equal(builtin.services.torchBackend, 'cpu');
  const override = installation({ HINDSIGHT_API_MENTAL_MODEL_REFRESH_LLM_PROVIDER: 'llamacpp' });
  const refresh = override.inspect(...args, '--memory-provider', 'ollama');
  assert.equal(refresh.memory.provider, 'ollama');
  assert.match(refresh.services.builtin.issue, /Choose a GGUF/);
  assert.ok(refresh.downloads.includes('hindsight-api-slim[local-llm]==1.3.1'));
  assert.equal(override.inspect(...args, '--memory', 'external').services.builtin, undefined);
  const indexed = installation({ HINDSIGHT_API_LLM_1_PROVIDER: 'llamacpp' }).inspect(...args);
  assert.equal(indexed.services.builtin, undefined);
  assert.doesNotMatch(indexed.downloads.join(' '), /llama-cpp|local-llm/);
  for (const choices of [[], ['--memory-provider', 'ollama'], ['--memory', 'external', '--memory-provider', 'llamacpp']]) {
    const review = inspect(...args, ...choices);
    assert.doesNotMatch([...review.downloads, ...review.services.guidance].join(' '), /llama-cpp|local-llm|GGUF/);
  }
});

test('a stopped switch to managed generation keeps the prior settings until installation is approved', { skip: !hasUv }, () => {
  const { inspect, home } = installation({ OPENAI_API_KEY: 'local input', AGENT_DATA_API_KEY: 'local input',
    HINDSIGHT_API_LLAMACPP_MODEL_PATH: '' });
  const external = 'http://127.0.0.1:8899';
  const saved = inspect(...setupArgs.slice(1), '--memory', 'external', '--memory-url', external,
    '--accept-endpoints', '--channel', 'terminal', '--apply');
  assert.ok(saved.completed.includes('settings'));
  const state = () => ['config.json', '.env'].map(name => readFileSync(join(home, name), 'utf8'));
  const previous = state();
  for (const provider of ['llamacpp', 'openai']) {
    const review = inspect('--memory', 'managed', '--memory-provider', provider, '--apply');
    assert.equal(review.status, 'needs-install');
    assert.ok(review.downloads.includes('hindsight-api==1.3.1'));
    assert.equal(review.downloads.includes('llama-cpp-python==0.3.38'), provider === 'llamacpp');
    assert.deepEqual(review.completed, []);
    assert.match(review.next, /same choices.*--apply --install/);
    assert.deepEqual(state(), previous);
    assert.equal(inspect().memory.origin, external);
  }
});

test('a model name or missing file cannot silently approve a built-in generation download', () => {
  const args = ['--provider', main.provider, '--model', main.model, '--memory-provider', 'llamacpp',
    '--memory-model', 'gemma-4-e2b-it'];
  const env = { OPENAI_API_KEY: 'local input', AGENT_DATA_API_KEY: 'local input' };
  const absent = installation(env);
  const review = absent.inspect(...args, '--apply');
  assert.match(review.services.builtin.issue, /choose.*GGUF/i);
  assert.equal(existsSync(join(absent.home, 'config.json')), false);
  const missing = join(absent.home, 'missing.gguf');
  const invalid = installation({ ...env, HINDSIGHT_API_LLAMACPP_MODEL_PATH: missing }).inspect(...args);
  assert.match(invalid.services.builtin.issue, /GGUF.*not found/i);
  assert.equal(JSON.stringify(invalid).includes(missing), false);
  const approved = installation({ ...env, HINDSIGHT_API_LLAMACPP_MODEL_PATH: '' }).inspect(...args);
  assert.equal(approved.services.builtin.issue, undefined);
  assert.match(approved.services.guidance.join(' '), /google_gemma-4-E2B-it-Q4_K_M.gguf.*first use/i);
});

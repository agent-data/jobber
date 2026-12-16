import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { main, setupArgs } from './model-catalog.mjs';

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

test('assisted review reports the next inputs without installing, writing or choosing a model', () => {
  const { home, inspect } = installation();
  assert.deepEqual(inspect().missing, ['provider', 'model', 'channel']);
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
  assert.deepEqual(result.missing, ['OPENAI_API_KEY', 'AGENT_DATA_API_KEY', 'LINQ_API_KEY', 'JOBBER_LINQ_OWNER_PHONE']);
  assert.ok(result.notices.some(line => line.includes('direct message history')));
  assert.equal(existsSync(join(home, 'linq-enrollment.json')), false);
});

test('starting an unfinished setup reports the missing steps without launching anything', () => {
  const { inspect, home } = installation();
  const report = inspect('--start');
  assert.equal(report.status, 'needs-input');
  assert.deepEqual(report.missing, ['provider', 'model', 'channel']);
  assert.equal(report.runtime, 'stopped');
  assert.equal(existsSync(join(home, 'runtime.json')), false);
});

test('missing software needs explicit installation consent and supports resuming from saved choices', { skip: !hasUv }, () => {
  const env = { OPENAI_API_KEY: 'local input', AGENT_DATA_API_KEY: 'local input' };
  const { inspect, home } = installation(env);
  const saved = inspect(...setupArgs.slice(1), '--channel', 'terminal', '--apply');
  assert.equal(saved.status, 'needs-install');
  assert.match(saved.next, /--apply --install/);
  assert.deepEqual(inspect().models.main, main);
  assert.equal(existsSync(join(home, 'hindsight')), false);
  assert.ok(!readFileSync(join(home, '.env'), 'utf8').includes('local input'));
});

test('missing uv gives the owner a setup prerequisite and never starts a download', () => {
  const empty = installation({ PATH: '' });
  const missingUv = empty.inspect(...setupArgs.slice(1), '--channel', 'terminal');
  assert.match(missingUv.next, /docs.astral.sh\/uv\/getting-started\/installation/);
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
  assert.deepEqual(inspect().missing, ['provider', 'model', 'channel']);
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
      HINDSIGHT_API_LLM_BASE_URL: 'http://127.0.0.1:9999/v1',
      OPENAI_API_KEY: 'local input', AGENT_DATA_API_KEY: 'local input', HINDSIGHT_API_LLM_API_KEY: 'local input',
    });
    const result = inspect(...setupArgs.slice(1), '--channel', 'terminal', '--apply');
    assert.deepEqual(result.endpoints, ['HINDSIGHT_API_LLM_BASE_URL']);
    assert.doesNotMatch(JSON.stringify(result), /9999|local input/);
    assert.equal(result.status, 'needs-confirmation');
    assert.equal(existsSync(join(home, 'config.json')), false);
  });

test('review surfaces operation, member and memory-only SDK bases before installing Hindsight', () => {
  const { inspect } = installation({
    ANTHROPIC_BASE_URL: 'http://127.0.0.1:9999',
    HINDSIGHT_API_RETAIN_LLM_BASE_URL: 'http://127.0.0.1:9998',
    HINDSIGHT_API_LLM_1_PROVIDER: 'openai',
    HINDSIGHT_API_LLM_1_BASE_URL: 'http://127.0.0.1:9997',
  });
  const flags = [...setupArgs.slice(1), '--channel', 'terminal'];
  assert.deepEqual(inspect(...flags, '--memory-provider', 'anthropic').endpoints,
    ['ANTHROPIC_BASE_URL', 'HINDSIGHT_API_RETAIN_LLM_BASE_URL', 'HINDSIGHT_API_LLM_1_BASE_URL']);
  assert.deepEqual(inspect(...flags, '--memory', 'external').endpoints, []);
});

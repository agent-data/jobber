import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setupArgs, switched } from './model-catalog.mjs';

test('one live model writer protects setup and credentials, and an abrupt exit permits retry', async t => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-save-'));
  const env = { PATH: process.env.PATH, HOME: home, JOBBER_HOME: home, JOBBER_HINDSIGHT_MODE: 'external', EVE_TELEMETRY_DISABLED: '1' };
  const run = (args, input) => spawnSync(process.execPath, ['scripts/jobber.mjs', ...args], { env, input, encoding: 'utf8' });
  assert.equal(run(setupArgs).status, 0);
  const settings = () => readFileSync(join(home, 'config.json'));
  const before = settings();
  const writer = spawn(process.execPath, ['--input-type=module', '-e', `
    import { updateSettings } from './models/settings.mjs';
    updateSettings(saved => {
      process.kill(process.pid, 'SIGSTOP');
      return saved;
    });
  `], { env });
  const exit = once(writer, 'exit');
  t.after(() => writer.kill('SIGKILL'));
  const deadline = Date.now() + 20_000;
  for (;;) {
    assert.ok(Date.now() < deadline, "Writer never stopped at the save boundary.");
    const status = spawnSync('ps', ['-p', String(writer.pid), '-o', 'stat='], { env, encoding: 'utf8' });
    assert.equal(status.status, 0);
    if (status.stdout.trim().startsWith('T')) break;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  const change = ['models', 'set', '--role', 'main', '--provider', switched.provider, '--model', switched.model];
  const secret = ['setup', '--credential', 'OPENAI_API_KEY', '--stdin'];
  for (const args of [change, secret, setupArgs]) {
    const result = run(args, 'local input');
    assert.equal(result.status, 1, args[0]);
    assert.match(result.stderr, /another .*update/i);
  }
  assert.deepEqual(settings(), before);
  writer.kill('SIGKILL');
  assert.equal((await exit)[1], 'SIGKILL');
  assert.equal(run(secret, 'local input').status, 0);
  assert.equal(run(change).status, 0);
  assert.equal(JSON.parse(settings()).models.main.model, switched.model);
  for (const name of ['config.json', '.env']) assert.equal(statSync(join(home, name)).mode & 0o777, 0o600);
});

for (const failure of ['exit', 'blocked rename']) test('combined save retries from committed input after ' + failure, () => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-interrupted-'));
  const env = { PATH: process.env.PATH, HOME: home, JOBBER_HOME: home, JOBBER_HINDSIGHT_MODE: 'external', EVE_TELEMETRY_DISABLED: '1' };
  const run = args => spawnSync(process.execPath, ['scripts/jobber.mjs', ...args], { env, encoding: 'utf8' });
  assert.equal(run(setupArgs).status, 0);
  const before = readFileSync(join(home, 'config.json'));
  // Let the real credential rename complete. Then exit or obstruct the
  // next real file operation, without creating an artificial service reply.
  const writer = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import fs from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    const rename = fs.renameSync;
    fs.renameSync = (from, to) => {
      rename(from, to);
      if (to !== process.env.JOBBER_HOME + '/.env') return;
      if (process.argv[1] === 'exit') process.exit(73);
      rename(process.env.JOBBER_HOME + '/config.json', process.env.JOBBER_HOME + '/preserved');
      fs.mkdirSync(process.env.JOBBER_HOME + '/config.json');
    };
    syncBuiltinESMExports();
    const { privateInputs } = await import('./scripts/setup-credentials.mjs');
    const { setup, home } = await import('./scripts/settings.mjs');
    const inputs = privateInputs();
    const completed = [];
    await inputs.collect('OPENAI_API_KEY', { stdin: true });
    try { setup(${JSON.stringify(switched)}, {}, undefined, completed, inputs, { names: ['OPENAI_API_KEY'] }); }
    catch (error) {
      if (error.code !== 'EISDIR') throw error;
      console.log(JSON.stringify(completed));
      fs.rmdirSync(home + '/config.json');
      rename(home + '/preserved', home + '/config.json');
    }
  `, failure], { env, input: 'local input', encoding: 'utf8' });
  assert.equal(writer.status, failure === 'exit' ? 73 : 0, writer.stderr);
  if (failure !== 'exit') assert.deepEqual(JSON.parse(writer.stdout), ['OPENAI_API_KEY']);
  assert.deepEqual(readFileSync(join(home, 'config.json')), before);
  const review = JSON.parse(run(['setup', '--json']).stdout);
  assert.equal(review.credentials.OPENAI_API_KEY, 'file');
  assert.equal(review.models.main.model, JSON.parse(before).models.main.model);
  assert.equal(run(['setup', '--provider', switched.provider, '--model', switched.model]).status, 0);
  assert.equal(JSON.parse(run(['setup', '--json']).stdout).models.main.model, switched.model);
});

test('startup rejects another terminal’s committed edit before the build', t => {
  const python = process.env.JOBBER_HINDSIGHT_PYTHON;
  if (!python) return t.skip('Requires Python with pg0 installed');
  for (const setting of ['model', 'credential']) {
    const home = mkdtempSync(join(tmpdir(), 'jobber-approval-'));
    const env = { PATH: process.env.PATH, HOME: home, JOBBER_HOME: home, JOBBER_HINDSIGHT_MODE: 'external',
      JOBBER_HINDSIGHT_PYTHON: python, EVE_TELEMETRY_DISABLED: '1', AGENT_DATA_API_KEY: 'local input' };
    const run = (args, input) => spawnSync(process.execPath, args, { env, input, encoding: 'utf8' });
    const cli = 'scripts/jobber.mjs';
    assert.equal(run([cli, ...setupArgs]).status, 0);
    const key = [cli, 'setup', '--credential', 'OPENAI_API_KEY', '--stdin'];
    assert.equal(run(key, 'local input').status, 0);
    const change = setting === 'model'
      ? [cli, 'models', 'set', '--role', 'main', '--provider', switched.provider, '--model', switched.model]
      : [...key, '--replace'];
    // Pause at the real reservation boundary while a second CLI commits.
    // Hold the runtime lock so even a regression cannot build or start.
    const result = run(['--input-type=module', '-e', `
      import fs from 'node:fs';
      import { spawnSync } from 'node:child_process';
      import { syncBuiltinESMExports } from 'node:module';
      import { acquireLock } from './models/private-files.mjs';
      const release = acquireLock(process.env.JOBBER_HOME, 'runtime.lock');
      const open = fs.openSync;
      fs.openSync = (path, ...args) => {
        if (path === process.env.JOBBER_HOME + '/activation.lock') {
          const other = spawnSync(process.execPath, ${JSON.stringify(change)}, { input: 'replacement' });
          if (other.status !== 0) throw new Error('Second terminal failed');
        }
        return open(path, ...args);
      };
      syncBuiltinESMExports();
      const { setupCommand } = await import('./scripts/setup-options.mjs');
      try { await setupCommand(['--json', '--start']); } finally { release(); }
    `]);
    assert.equal(result.status, 1, result.stderr);
    const report = JSON.parse(result.stdout);
    assert.match(report.next, setting === 'model' ? /Settings changed/ : /environment changed/);
    assert.deepEqual(report.completed, []);
    assert.doesNotMatch(result.stderr, /Building Jobber/);
    assert.equal(report.modelReadiness, undefined);
  }
});

test('a concurrent preference edit prevents both credential and model replacement', () => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-preferences-'));
  const env = { PATH: process.env.PATH, HOME: home, JOBBER_HOME: home, JOBBER_HINDSIGHT_MODE: 'external', EVE_TELEMETRY_DISABLED: '1' };
  const initial = spawnSync(process.execPath, ['scripts/jobber.mjs', ...setupArgs], { env });
  assert.equal(initial.status, 0);
  const config = readFileSync(join(home, 'config.json'));
  const credentials = readFileSync(join(home, '.env'));
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { readFileSync, writeFileSync } from 'node:fs';
    import { setup, home } from './scripts/settings.mjs';
    import { privateInputs } from './scripts/setup-credentials.mjs';
    const inputs = privateInputs();
    const path = home + '/workspace/notification-preferences.md';
    const original = readFileSync(path, 'utf8');
    await inputs.collect('OPENAI_API_KEY', { stdin: true });
    writeFileSync(path, 'Tell me here.');
    setup(${JSON.stringify(switched)}, { notificationPreferences: { original, content: 'Use my phone.' } },
      undefined, [], inputs, { names: ['OPENAI_API_KEY'] });
  `], { env, input: 'local input', encoding: 'utf8' });
  assert.match(result.stderr, /preferences changed/);
  assert.ok(readFileSync(join(home, '.env')).equals(credentials));
  assert.deepEqual(readFileSync(join(home, 'config.json')), config);
});

test('an existing memory key stays with its original URL through a setup URL edit', () => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-memory-pair-'));
  const env = { PATH: process.env.PATH, HOME: home, JOBBER_HOME: home, EVE_TELEMETRY_DISABLED: '1' };
  const run = (args, input, additional) => spawnSync(process.execPath, args,
    { env: { ...env, ...additional }, input, encoding: 'utf8' });
  const setup = (...args) => run(['scripts/jobber.mjs', 'setup', '--json', ...args]);
  const old = 'http://127.0.0.1:19876/first';
  const next = 'http://127.0.0.1:19876/second';
  for (const name of ['OPENAI_API_KEY', 'AGENT_DATA_API_KEY']) {
    const result = run(['scripts/jobber.mjs', 'setup', '--credential', name, '--stdin'], name + ' local input');
    assert.equal(result.status, 0, result.stderr);
  }
  const save = ['--apply', '--memory', 'external', '--accept-endpoints'];
  assert.equal(JSON.parse(setup(...setupArgs.slice(1), ...save, '--memory-url', old).stdout).completed.includes('settings'), true);
  const path = join(home, '.env');
  const { appendFileSync } = process.getBuiltinModule('node:fs');
  appendFileSync(path, 'HINDSIGHT_API_KEY=earlier\n');
  const child = ['--input-type=module', '-e', `
    import { settings, eveEnvironment } from './scripts/settings.mjs';
    const { hindsight } = settings().values;
    const env = eveEnvironment(hindsight);
    console.log(JSON.stringify({ url: hindsight.url, attached: Boolean(env.HINDSIGHT_API_KEY),
      metadata: Object.hasOwn(env, 'JOBBER_HINDSIGHT_KEY_URL') }));
  `];
  const access = extra => JSON.parse(run(child, undefined, extra).stdout);
  assert.deepEqual(access(), { url: old, attached: true, metadata: false });
  const before = readFileSync(path);
  for (const address of [old, old + '/third']) {
    const changedAgain = run(['--input-type=module', '-e', `
      import { privateInputs } from './scripts/setup-credentials.mjs';
      import assert from 'node:assert/strict';
      const edits = privateInputs();
      await edits.collect('HINDSIGHT_API_KEY', { stdin: true, replace: true, address: process.argv[1] });
      assert.throws(() => edits.save([], undefined, undefined, process.argv[2]), /address changed/);
      edits.discard(['HINDSIGHT_API_KEY']);
    `, next, address], 'second address input');
    assert.equal(changedAgain.status, 0, changedAgain.stderr);
    assert.deepEqual(readFileSync(path), before);
    assert.deepEqual(access(), { url: old, attached: true, metadata: false });
  }
  const result = setup(...save, '--memory-url', next);
  assert.equal(JSON.parse(result.stdout).completed.includes('settings'), true, result.stderr);
  assert.deepEqual(access({ JOBBER_HINDSIGHT_KEY_URL: next }), { url: next, attached: false, metadata: false });
  assert.equal(run(['scripts/jobber.mjs', 'setup', '--credential', 'HINDSIGHT_API_KEY', '--stdin', '--replace'], 'new local input').status, 0);
  assert.deepEqual(access(), { url: next, attached: true, metadata: false });
  assert.equal(JSON.parse(setup(...save, '--memory-url', old).stdout).completed.includes('settings'), true);
  assert.deepEqual(access(), { url: old, attached: false, metadata: false });
});

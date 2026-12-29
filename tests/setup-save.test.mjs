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

test('an interrupted credential save leaves committed input and the old model available for retry', () => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-interrupted-'));
  const env = { PATH: process.env.PATH, HOME: home, JOBBER_HOME: home, JOBBER_HINDSIGHT_MODE: 'external', EVE_TELEMETRY_DISABLED: '1' };
  const run = args => spawnSync(process.execPath, ['scripts/jobber.mjs', ...args], { env, encoding: 'utf8' });
  assert.equal(run(setupArgs).status, 0);
  const before = readFileSync(join(home, 'config.json'));
  const writer = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { privateInputs } from './scripts/setup-credentials.mjs';
    const inputs = privateInputs();
    await inputs.collect('OPENAI_API_KEY', { stdin: true });
    inputs.save(['OPENAI_API_KEY'], () => process.exit(73));
  `], { env, input: 'local input', encoding: 'utf8' });
  assert.equal(writer.status, 73, writer.stderr);
  assert.deepEqual(readFileSync(join(home, 'config.json')), before);
  const review = JSON.parse(run(['setup', '--json']).stdout);
  assert.equal(review.credentials.OPENAI_API_KEY, 'file');
  assert.equal(review.models.main.model, JSON.parse(before).models.main.model);
  assert.equal(run(['models', 'set', '--role', 'main', '--provider', switched.provider, '--model', switched.model]).status, 0);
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
      undefined, [], inputs, ['OPENAI_API_KEY']);
  `], { env, input: 'local input', encoding: 'utf8' });
  assert.match(result.stderr, /preferences changed/);
  assert.ok(readFileSync(join(home, '.env')).equals(credentials));
  assert.deepEqual(readFileSync(join(home, 'config.json')), config);
});

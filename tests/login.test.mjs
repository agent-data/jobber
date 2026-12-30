import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { loginDefinition } from '../scripts/login.mjs';

// Linux containers can have a real overlay mount but no stable filesystem
// UUID. Verify the refusal separately from native unit formatting.
function identifiable(home) {
  if (process.platform !== 'linux') return true;
  for (const path of [join(import.meta.dirname, '..'), home]) {
    const result = spawnSync('/usr/bin/findmnt', ['-n', '-o', 'UUID', '--target', path], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    if (!result.stdout.trim()) {
      assert.throws(() => loginDefinition('linux', home), /Cannot verify the mounted installation volume/);
      return false;
    }
  }
  return true;
}

test('manager arguments preserve paths without shell expansion or refuse an unidentified volume', t => {
  const home = mkdtempSync(join(tmpdir(), 'Jobber $USER & 100% '));
  if (!identifiable(home)) return t.diagnostic('No filesystem UUID. Verified manual fallback.');
  const plist = loginDefinition('darwin', home);
  const unit = loginDefinition('linux', home);
  assert.ok(plist.contents.includes('&amp;'));
  assert.ok(plist.contents.includes('<key>SuccessfulExit</key><false/>'));
  assert.ok(unit.contents.includes('Restart=on-failure'));
  assert.ok(unit.contents.includes('KillMode=mixed'));
  assert.ok(unit.contents.includes('100%%'));
  assert.ok(unit.contents.includes('ExecStart=:'));
  assert.deepEqual(unit.argv, plist.argv);
  assert.ok(unit.argv.includes(home));
  if (process.platform === 'darwin') {
    const file = join(home, 'test.plist');
    writeFileSync(file, plist.contents, { mode: 0o600 });
    const result = spawnSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', file], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout).ProgramArguments, plist.argv);
  }
});

test('missing installation fails before creating a replacement home', () => {
  const parent = mkdtempSync(join(tmpdir(), 'jobber-login-'));
  const home = join(parent, 'missing');
  const result = spawnSync(process.execPath, [join(import.meta.dirname, '../scripts/service.mjs'), home],
    { env: { PATH: process.env.PATH, HOME: parent }, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /missing|mount/i);
  assert.equal(existsSync(home), false);
});

test('invalid private settings stop the foreground startup without retries or exposing input', t => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-login-'));
  if (!identifiable(home)) return t.skip('Valid installation identity requires a filesystem UUID.');
  writeFileSync(join(home, 'config.json'), 'private unfinished edit', { mode: 0o600 });
  const { argv } = loginDefinition(process.platform, home);
  const result = spawnSync(argv[0], argv.slice(1), { env: { PATH: process.env.PATH, HOME: home }, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /setup/i);
  assert.doesNotMatch(result.stderr, /private unfinished edit/);
  assert.equal(existsSync(join(home, 'runtime.json')), false);
});

for (const name of ['runtime-operation.json', 'runtime.json']) {
  test('unreadable ' + name + ' blocks a foreground launch without retry or disclosure', () => {
    const home = mkdtempSync(join(tmpdir(), 'jobber-invalid-owner-'));
    const file = join(home, name);
    writeFileSync(file, 'private unfinished edit', { mode: 0o600 });
    const run = "import { serve } from './scripts/runtime.mjs'; await serve(process.cwd());";
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', run], {
      env: { PATH: process.env.PATH, HOME: home, JOBBER_HOME: home, EVE_TELEMETRY_DISABLED: '1' },
      cwd: join(import.meta.dirname, '..'), encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, /ownership.*status/i);
    assert.doesNotMatch(result.stderr + result.stdout, /private unfinished edit/);
    assert.equal(readFileSync(file, 'utf8'), 'private unfinished edit');
    assert.equal(existsSync(join(home, 'runtime.json')), name === 'runtime.json');
    assert.equal(existsSync(join(home, 'connection.json')), false);
  });
}

test('an unsuccessful first login leaves setup pending and creates no credential', () => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-login-key-'));
  const env = { PATH: process.env.PATH, HOME: home, JOBBER_HOME: home, JOBBER_HINDSIGHT_MODE: 'external',
    HINDSIGHT_API_URL: 'http://127.0.0.1:61999', EVE_TELEMETRY_DISABLED: '1', AGENT_DATA_API_KEY: '  ' };
  const invoke = (...args) => spawnSync(process.execPath, args, { env, encoding: 'utf8' });
  const setup = (...args) => invoke('scripts/jobber.mjs', 'setup', ...args);
  const preparation = setup('--provider', 'openai', '--model', 'gpt-4.1');
  assert.equal(preparation.status, 0, preparation.stderr);
  // Exercise the foreground entry directly. Never register a login service.
  const login = invoke('--input-type=module', '-e', "import { serve } from './scripts/runtime.mjs'; await serve(process.cwd());");
  assert.equal(login.status, 0);
  const state = JSON.parse(readFileSync(join(home, 'runtime.json')));
  assert.equal(state.state, 'stopped');
  assert.equal(JSON.parse(setup('--json').stdout).previousLaunch, false);
  assert.match(state.startupIssue, /agent-data/);
  assert.equal(existsSync(join(home, 'connection.json')), false);
  const manual = invoke('scripts/jobber.mjs', 'start');
  assert.equal(manual.status, 1);
  assert.equal(manual.stdout, '');
  assert.match(manual.stderr, /^Set the agent-data search key before starting Jobber\.\nnpm run setup\n$/);
  assert.equal(existsSync(join(home, 'connection.json')), false);
});

test('start in a fresh checkout points to setup before creating the private home or a lock', () => {
  const owner = mkdtempSync(join(tmpdir(), 'jobber-unconfigured-'));
  const home = join(owner, '.jobber');
  const env = { PATH: process.env.PATH, HOME: owner, JOBBER_HOME: home, TMPDIR: tmpdir(),
    EVE_TELEMETRY_DISABLED: '1', npm_config_offline: 'true' };
  const run = action => spawnSync('npm', ['run', '--silent', action], { env, encoding: 'utf8' });
  const start = run('start');
  assert.equal(start.status, 1);
  assert.equal(start.stdout, '');
  assert.equal(start.stderr, 'Finish setup before starting Jobber.\nnpm run setup\n');
  assert.equal(existsSync(home), false);
  const stop = run('stop');
  assert.equal(stop.status, 0);
  assert.equal(stop.stdout, 'Jobber is stopped.\n');
  assert.equal(existsSync(home), false);
});

test('missing build keeps manual and saved login startup stopped before manager access', () => {
  const owner = mkdtempSync(join(tmpdir(), 'jobber-no-build-'));
  const home = join(owner, '.jobber');
  const app = join(owner, 'app');
  const root = join(import.meta.dirname, '..');
  // Use the actual launcher and dependencies without an existing checkout build.
  cpSync(join(root, 'scripts'), join(app, 'scripts'), { recursive: true });
  for (const name of ['models', 'agent', 'node_modules', 'notifications', 'scheduling', 'patches'])
    symlinkSync(join(root, name), join(app, name), 'dir');
  const env = { PATH: process.env.PATH, HOME: owner, JOBBER_HOME: home, JOBBER_HINDSIGHT_MODE: 'external',
    HINDSIGHT_API_URL: 'http://127.0.0.1:61999', EVE_TELEMETRY_DISABLED: '1', AGENT_DATA_API_KEY: 'local input' };
  const run = (...args) => spawnSync(process.execPath, ['scripts/jobber.mjs', ...args],
    { cwd: app, env, encoding: 'utf8' });
  const saved = run('setup', '--provider', 'openai', '--model', 'gpt-4.1');
  assert.equal(saved.status, 0, saved.stderr);
  const file = join(home, 'config.json');
  const settings = JSON.parse(readFileSync(file));
  for (const login of [false, true]) {
    // A saved preference never authorizes changing the test machine's manager.
    const selected = JSON.stringify({ ...settings, login });
    writeFileSync(file, selected);
    const start = run('start');
    assert.equal(start.status, 1);
    assert.equal(start.stdout, '');
    assert.equal(start.stderr, 'Finish setup before starting Jobber.\nnpm run setup\n');
    assert.equal(readFileSync(file, 'utf8'), selected);
    assert.equal(existsSync(join(home, 'runtime.json')), false);
    assert.equal(existsSync(join(home, 'connection.json')), false);
  }
});

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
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

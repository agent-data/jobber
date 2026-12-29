import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { loginDefinition } from '../scripts/login.mjs';

test('manager arguments preserve paths without shell expansion', () => {
  const home = mkdtempSync(join(tmpdir(), 'Jobber $USER & 100% '));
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
  const { argv } = loginDefinition(process.platform, parent);
  const result = spawnSync(argv[0], argv.slice(1).map(arg => arg === parent ? home : arg),
    { env: { PATH: process.env.PATH, HOME: parent }, encoding: 'utf8' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /missing|mount/i);
  assert.equal(process.getBuiltinModule('node:fs').existsSync(home), false);
});

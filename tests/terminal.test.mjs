import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

function run(...args) {
  const home = mkdtempSync(join(tmpdir(), 'jobber-terminal-'));
  return spawnSync(process.execPath, ['scripts/jobber.mjs', 'connect', ...args], {
    env: { HOME: home, JOBBER_HOME: home, PATH: process.env.PATH }, encoding: 'utf8',
  });
}
for (const flag of ['-h', '--help']) test('terminal ' + flag + ' lists lifecycle commands before setup', () => {
  const result = run(flag);
  assert.match(result.stdout, /start +Start.*\n.*stop +Stop.*\n.*status +Check/);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^\.\/scripts\/jobber uninstall +Review removal/m);
  assert.match(result.stdout, /fresh/);
  assert.match(result.stdout, /--session ID/);
  assert.match(result.stdout, /disconnect/);
});

test('a missing ID or extra destination cannot turn a resume into a fresh or redirected prompt', () => {
  for (const args of [['--session'], ['--session', ''], ['--url', 'http://localhost']]) {
    const result = run(...args);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /--session ID/);
    assert.doesNotMatch(result.stderr, /Jobber is not ready/);
  }
});

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const home = () => mkdtempSync(join(tmpdir(), 'jobber-server-'));
function run(directory, program, env = {}) {
  return execFileSync(process.execPath, ['--input-type=module', '-e', program], {
    env: { HOME: directory, JOBBER_HOME: directory, ...env }, encoding: 'utf8',
  }).trim();
}

test('a private server edit can be discarded or saved keyless without a shell key following it after restart', () => {
  const directory = home();
  const shell = { JOBBER_CUSTOM_BASE_URL: 'http://localhost:11434/v1', JOBBER_CUSTOM_API_KEY: 'local input' };
  const inspect = `
    import { eveEnvironment, fromShell } from './scripts/settings.mjs';
    const env = eveEnvironment({ url: 'http://127.0.0.1:8888' });
    console.log([env.JOBBER_CUSTOM_BASE_URL, !!env.JOBBER_CUSTOM_API_KEY, fromShell('JOBBER_CUSTOM_BASE_URL')].join(' '));
  `;
  const draft = `
    import { privateInputs } from './scripts/setup-credentials.mjs';
    const inputs = privateInputs();
    const values = { JOBBER_CUSTOM_BASE_URL: 'http://localhost:1234/v1', JOBBER_CUSTOM_API_KEY: '' };
    inputs.stage(values);
  `;
  assert.equal(run(directory, draft + 'inputs.discard(Object.keys(values));' + inspect, shell),
    'http://localhost:11434/v1 true true');
  run(directory, draft + 'inputs.save(Object.keys(values));', shell);
  assert.equal(run(directory, inspect, shell), 'http://localhost:1234/v1 false false');
});

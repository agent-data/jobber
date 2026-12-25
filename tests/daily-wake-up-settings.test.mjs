import { setupArgs } from './model-catalog.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const script = new URL('../scripts/jobber.mjs', import.meta.url);
function run(home, operation, overrides) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(JOBBER_|HINDSIGHT_|OPENAI_|ANTHROPIC_|AI_GATEWAY_|AGENT_DATA_)/.test(key)));
  return spawnSync(process.execPath, [script.pathname, ...[operation].flat()], {
    env: { ...env, JOBBER_HINDSIGHT_MODE: 'external', JOBBER_HOME: home, ...overrides }, encoding: 'utf8',
  });
}

test('setup uses the configured host timezone and preserves a saved choice', () => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-wakeup-timezone-'));
  const initial = run(home, setupArgs, { TZ: 'America/Chicago' });
  assert.equal(initial.status, 0, initial.stderr);
  const path = join(home, 'config.json');
  const config = JSON.parse(readFileSync(path, 'utf8'));
  assert.equal(config.scheduling.timezone, 'America/Chicago');
  config.scheduling.timezone = 'America/Denver';
  writeFileSync(path, JSON.stringify(config));
  assert.equal(run(home, setupArgs, { TZ: 'America/New_York' }).status, 0);
  assert.equal(JSON.parse(readFileSync(path, 'utf8')).scheduling.timezone, 'America/Denver');
});

test('explicit timezone resolves a missing host zone and invalid explicit zones fail', () => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-wakeup-explicit-timezone-'));
  const configured = run(home, setupArgs, { TZ: 'Invalid/Zone', JOBBER_TIMEZONE: 'America/Denver' });
  assert.equal(configured.status, 0, configured.stderr);
  const invalid = run(home, 'config', { JOBBER_TIMEZONE: 'Invalid/Zone' });
  assert.notEqual(invalid.status, 0);
  assert.match(invalid.stderr, /scheduling.timezone.*JOBBER_TIMEZONE.*IANA timezone/);
});

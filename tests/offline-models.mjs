// Run after a real build without Gateway access or a cached catalog.
// Supply JOBBER_TEST_MODEL_METADATA from a separate populated build for
// genuine model IDs and an independently recorded context window.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { first, setupArgs } from './model-catalog.mjs';
import { withListedCapacity } from '../scripts/model-readiness.mjs';

test('a real empty catalog permits provider capacity for an unlisted model', async () => {
  const choice = { provider: 'gateway', model: first.slug, reasoning: 'provider-default' };
  assert.equal((await withListedCapacity(choice, first.contextWindowTokens)).modelContextWindowTokens, first.contextWindowTokens);
});

test('an offline build leaves direct models available and identifies only the blocked Gateway override', () => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-offline-'));
  const run = (...args) => execFileSync(process.execPath, ['scripts/jobber.mjs', ...args], {
    cwd: new URL('../', import.meta.url), encoding: 'utf8',
    env: { HOME: home, JOBBER_HOME: home, JOBBER_HINDSIGHT_MODE: 'external', PATH: process.env.PATH },
  });
  run(...setupArgs);
  const deep = ['models', 'set', '--role', 'deep', '--provider', 'gateway', '--model', first.slug];
  run(...deep);
  const status = JSON.parse(run('status'));
  const report = status.modelReadiness;
  assert.equal(status.state, 'stopped');
  assert.equal(report.build.inspection, 'ready');
  assert.ok(report.build.diagnostics.codes.includes('compile/model-metadata-unavailable'));
  assert.equal(report.build.catalogEntries, 0);
  assert.equal(report.build.fetchedAt, null);
  assert.deepEqual(JSON.parse(run('config')).modelReadiness, report);
  assert.equal(report.main.status, 'unknown-capacity');
  assert.equal(report.deep.status, 'blocked');
  assert.match(report.deep.next, /ai-gateway.vercel.sh.*npm run build/);
  assert.match(report.deep.next, /--role deep.*--context-window/);
  assert.equal(report.quick.status, 'adapter-constructed');
  assert.deepEqual(JSON.parse(run('setup', '--json')).modelReadiness, report);
  run(...deep, '--context-window', String(first.contextWindowTokens));
  const repaired = JSON.parse(run('status'));
  assert.equal(repaired.modelReadiness.deep.status, 'resolved');
  assert.equal(repaired.modelReadiness.deep.contextWindowTokens, first.contextWindowTokens);
  assert.deepEqual(repaired.modelReadiness.main, report.main);
  assert.deepEqual(repaired.modelSettings.effective.quick, status.modelSettings.effective.quick);
});

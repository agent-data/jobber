import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

// A separately supplied real retained installation; never manufacture a receipt.
const capture = process.env.JOBBER_MODEL_MIGRATION_CAPTURE;
if (!capture) throw new Error('Set JOBBER_MODEL_MIGRATION_CAPTURE to the retained real config.json/runtime.json directory.');
const appRoot = fileURLToPath(new URL('../', import.meta.url));
test('setup does not infer a missing main model from retained installation receipts', () => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-model-migration-'));
  cpSync(join(capture, 'config.json'), join(home, 'config.json'));
  cpSync(join(capture, 'runtime.json'), join(home, 'runtime.json'));
  const before = JSON.parse(readFileSync(join(home, 'config.json')));
  before.workspace = join(home, 'workspace');
  writeFileSync(join(home, 'config.json'), JSON.stringify(before));
  const oldReceipt = readFileSync(join(home, 'runtime.json'), 'utf8');
  writeFileSync(join(home, '.env'), '# Existing user comment remains.\n');
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(JOBBER_|HINDSIGHT_|OPENAI_|ANTHROPIC_|AI_GATEWAY_|AGENT_DATA_)/.test(key)));
  const result = spawnSync(process.execPath, [join(appRoot, 'scripts/jobber.mjs'), 'setup'], {
    cwd: appRoot, env: { ...env, JOBBER_HOME: home, EVE_TELEMETRY_DISABLED: '1' }, encoding: 'utf8',
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /--provider .*--model/);
  assert.deepEqual(JSON.parse(readFileSync(join(home, 'config.json'))), before);
  assert.equal(readFileSync(join(home, 'runtime.json'), 'utf8'), oldReceipt);
  assert.equal(readFileSync(join(home, '.env'), 'utf8'), '# Existing user comment remains.\n');
});

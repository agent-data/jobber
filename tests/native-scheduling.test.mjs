import { setupArgs } from './model-catalog.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const appRoot = fileURLToPath(new URL('../', import.meta.url));

test('native search schedules require an authored definition and preserve unrelated schedules', () => {
  const home = mkdtempSync(join(tmpdir(), 'jobber-native-schedule-'));
  const root = join(home, 'project');
  for (const entry of ['agent', 'scripts', 'models', 'scheduling', 'notifications', 'patches', 'package.json', 'tsconfig.json']) cpSync(join(appRoot, entry), join(root, entry), { recursive: true });
  symlinkSync(join(appRoot, 'node_modules'), join(root, 'node_modules'), 'dir');
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(JOBBER_|HINDSIGHT_|OPENAI_|ANTHROPIC_|AI_GATEWAY_|AGENT_DATA_)/.test(key)));
  const run = (...args) => spawnSync(process.execPath, [join(root, 'scripts/jobber.mjs'), ...args], {
    cwd: root, env: { ...env, JOBBER_HINDSIGHT_MODE: 'external', JOBBER_HOME: home, EVE_TELEMETRY_DISABLED: '1' }, encoding: 'utf8',
  });
  assert.equal(run(...setupArgs).status, 0);
  const compile = () => {
    const result = run('build');
    assert.equal(result.status, 0, result.stdout + result.stderr);
    const inspected = run('info');
    assert.equal(inspected.status, 0, inspected.stderr);
    return JSON.parse(inspected.stdout);
  };
  assert.deepEqual(compile().schedules, []);
  const definition = "import { defineSearchSchedule } from '../lib/scheduled-search';\nexport default defineSearchSchedule({ name: 'my-search', cron: '17 9 * * 1', timezone: 'America/Mexico_City', intent: 'Reconsider saved postings using my current preferences.' });\n";
  mkdirSync(join(root, 'agent/schedules'), { recursive: true });
  const source = join(root, 'agent/schedules/my-search.ts');
  writeFileSync(source, definition);
  assert.equal(run(...setupArgs).status, 0);
  assert.equal(readFileSync(source, 'utf8'), definition);
  const manifest = compile();
  assert.equal(manifest.schedules.length, 1);
  assert.equal(manifest.schedules[0], 'my-search');
  // A real user-authored native definition, compiled only. No clock or model runs.
  writeFileSync(join(root, 'agent/schedules/maintenance-probe.ts'), "import { defineSchedule } from 'eve/schedules';\nexport default defineSchedule({ cron: '19 9 * * 1', timezone: 'America/Mexico_City', run() {} });\n");
  unlinkSync(source);
  const preferences = join(home, 'workspace', 'notification-preferences.md');
  unlinkSync(preferences);
  assert.deepEqual(compile().schedules, ['maintenance-probe']);
  assert.equal(existsSync(preferences), false, 'ordinary build must not recreate deleted guidance');
});

import { buildCaches, buildOutputs, preparing } from './generated-files.mjs';
import { command } from './setup-commands.mjs';
import { buildChannels, verifyChannels } from './channel-build.mjs';
import { isDeepStrictEqual } from 'node:util';
import { verifyEvePatch } from './check-eve-patch.mjs';
import { platformEnvironment } from './service-environment.mjs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { eveEnvironment, settings } from './settings.mjs';
import { buildSettings, modelSettingsReport } from '../models/settings.mjs';
import { runtimeRecord } from './activation.mjs';
import { lockRuntime } from './runtime.mjs';

const appRoot = fileURLToPath(new URL('../', import.meta.url));
const snapshotPath = join(appRoot, '.jobber-build', 'config.json');
const builtPath = join(appRoot, '.output', 'jobber-config.json');
const nativeBuiltPath = join(appRoot, '.output', 'jobber-native-models.json');
const mainSource = join(appRoot, 'agent', 'agent.ts');
const buildEnvironment = () => ({ ...platformEnvironment(), EVE_TELEMETRY_DISABLED: process.env.EVE_TELEMETRY_DISABLED });
export function nativeSource() {
  return { path: mainSource, sha256: createHash('sha256').update(readFileSync(mainSource)).digest('hex') };
}
function inspectBuiltModels(connections) {
  // Eve 1.11 removed the private compiled manifest. Public CLI inspection reports
  // the root model and subagent inventory, not the deep model or per-turn memo.
  // Contract, retained policy, and evidence limits: ../docs/model-controls.md.
  const result = spawnSync(process.execPath, [join(appRoot, 'node_modules/eve/bin/eve.js'), 'info', '--json'], {
    cwd: appRoot, env: buildEnvironment(), encoding: 'utf8',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Native build inspection failed: ${result.stderr}`);
  const catalog = JSON.parse(result.stdout);
  if (catalog.status !== 'ready' || !catalog.subagents.includes('posting_reviewer'))
    throw new Error(`Native build inspection is not ready or lacks posting_reviewer. Inspect ${command('info')}.`);
  verifyChannels(catalog, connections);
  return {
    models: { main: { model: catalog.model }, deep: { mode: 'not-inspected' } },
    declaredPolicy: 'Main and deep resolve shared saved settings per turn. This is authored policy, not an observed model call.',
    evidence: { kind: 'eve-info', status: catalog.status, subagents: catalog.subagents,
      limitation: 'A null root model means no compiled default. The offline catalog does not expose dynamic resolution, the deep model, or memo lifetime. Native runtime info and model.started events establish runtime declarations and actual selection.' },
  };
}
export function execute(script, args, dev = false) {
  if (!existsSync(join(appRoot, script))) throw new Error('Jobber dependencies are missing. Install the package dependencies before this operation; see README.md.');
  const env = dev ? eveEnvironment(JSON.parse(readFileSync(snapshotPath, 'utf8')).hindsight) : buildEnvironment();
  const result = spawnSync(process.execPath, [join(appRoot, script), ...args], { cwd: appRoot, env, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${script} ${args[0] ?? ''} failed (${result.signal ?? result.status}). See the native error above.`);
}

// Both callers hold the command reservation. A login or recovering service
// can also start, so check the receipt under the service lock before writes.
export async function build() {
  verifyEvePatch(appRoot);
  const release = lockRuntime();
  try {
    const record = runtimeRecord();
    if (record && record.state !== 'stopped')
      throw new Error('Stop Jobber before building. Check the running installation with ' + command('status') + '.');
    const recordBuild = preparing([...buildOutputs, ...buildCaches]);
    await buildStopped();
    recordBuild();
  } finally { release(); }
}

async function buildStopped() {
  const { values } = settings();
  const { modelReadiness, showModelReadiness } = await import('./model-readiness.mjs');
  // Native preview parses the same recurrence as schedule(); construction opens no connection.
  const { PgBoss } = await import('pg-boss');
  new PgBoss({}).previewSchedule(values.notifications.recoveryCron, { count: 1 });
  mkdirSync(values.workspace, { recursive: true });
  mkdirSync(join(appRoot, '.jobber-build'), { recursive: true });
  const buildValues = buildSettings(values);
  buildChannels(appRoot, buildValues.connections, () => {
    const previous = existsSync(snapshotPath) ? readFileSync(snapshotPath, 'utf8') : null;
    writeFileSync(snapshotPath, `${JSON.stringify(buildValues, null, 2)}\n`);
    try {
      execute('node_modules/typescript/bin/tsc', []);
      execute('node_modules/eve/bin/eve.js', ['build', ...process.argv.slice(3)]);
      const nativeBuilt = { source: nativeSource(), ...inspectBuiltModels(buildValues.connections) };
      if (!isDeepStrictEqual(buildSettings(settings().values).connections, buildValues.connections))
        throw new Error('Connections changed while building. Check settings and build again.');
      writeFileSync(builtPath, `${JSON.stringify(buildValues, null, 2)}\n`);
      writeFileSync(nativeBuiltPath, `${JSON.stringify(nativeBuilt, null, 2)}\n`);
    } catch (error) {
      if (previous === null) unlinkSync(snapshotPath);
      else writeFileSync(snapshotPath, previous);
      throw error;
    }
  });
  showModelReadiness(await modelReadiness(modelSettingsReport(values.models)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await build();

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

const operation = process.argv[2];
const terminalHelp = ['connect', 'usage', 'remote-info'].includes(operation) &&
  process.argv.length === 4 && ['-h', '--help'].includes(process.argv[3]);
const needsSettings = operation !== 'setup' && !terminalHelp;
// Setup help and usage must work before loading the owner's private environment.
// https://nodejs.org/api/esm.html#import-expressions
const { configPath, envPath, eveEnvironment, home, settings } =
  needsSettings ? await import('./settings.mjs') : {};
const { buildSettings, modelSettingsReport, readModelSettings } =
  needsSettings ? await import('../models/settings.mjs') : {};

const appRoot = fileURLToPath(new URL('../', import.meta.url));
const snapshotPath = join(appRoot, '.jobber-build', 'config.json');
const builtPath = join(appRoot, '.output', 'jobber-config.json');
const nativeBuiltPath = join(appRoot, '.output', 'jobber-native-models.json');
const mainSource = join(appRoot, 'agent', 'agent.ts');
const buildEnvironment = () => ({ ...platformEnvironment(), EVE_TELEMETRY_DISABLED: process.env.EVE_TELEMETRY_DISABLED });
if (['build', 'start', 'info', 'dev'].includes(operation)) verifyEvePatch(appRoot);
function nativeSource() {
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
function execute(script, args) {
  if (!existsSync(join(appRoot, script))) throw new Error('Jobber dependencies are missing. Install the package dependencies before this operation; see README.md.');
  const env = operation === 'dev' ? eveEnvironment() : buildEnvironment();
  const result = spawnSync(process.execPath, [join(appRoot, script), ...args], { cwd: appRoot, env, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${script} ${args[0] ?? ''} failed (${result.signal ?? result.status}). See the native error above.`);
}
async function configuration() {
  const { modelReadiness } = await import('./model-readiness.mjs');
  const { providerKeys } = await import('../models/native.mjs');
  const { privateInput } = await import('../models/direct-endpoints.mjs');
  const models = readModelSettings();
  const { values: requested, sources } = settings();
  const built = existsSync(builtPath) ? JSON.parse(readFileSync(builtPath, 'utf8')) : null;
  const nativeBuilt = existsSync(nativeBuiltPath) ? JSON.parse(readFileSync(nativeBuiltPath, 'utf8')) : null;
  const source = nativeSource();
  const nativeModels = { authority: configPath + ':models', definitionSource: source,
    built: nativeBuilt?.models ?? null, builtSource: nativeBuilt?.source ?? null,
    builtPolicy: nativeBuilt?.declaredPolicy ?? null, builtEvidence: nativeBuilt?.evidence ?? null,
    ...modelSettingsReport(models) };
  return { home, project: appRoot, configPath, envPath, requested, sources, built, nativeModels,
    modelReadiness: await modelReadiness(nativeModels),
    pendingBuild: !built || JSON.stringify(buildSettings(requested)) !== JSON.stringify(buildSettings(built)) || source.sha256 !== nativeBuilt?.source.sha256, running: 'Not checked by this command.',
    runtime: { node: process.version, dependencies: JSON.parse(readFileSync(join(appRoot, 'package.json'), 'utf8')).dependencies },
    credentials: Object.fromEntries([...Object.values(providerKeys), 'AGENT_DATA_API_KEY', 'HINDSIGHT_API_LLM_API_KEY', 'HINDSIGHT_API_KEY', 'LINQ_API_KEY', 'LINQ_WEBHOOK_SECRET'].map(key => [key, Boolean(privateInput(key)?.trim())])),
  };
}
if (terminalHelp) {
  const { help } = await import('./terminal.mjs');
  console.log(help);
} else if (operation === 'setup') {
  const { setupCommand } = await import('./setup-options.mjs');
  await setupCommand(process.argv.slice(3));
} else if (operation === 'models' || operation === 'config') {
  const { modelCommand } = await import('./models.mjs');
  try {
    const result = operation === 'config' ? await configuration() : await modelCommand(process.argv.slice(3));
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    // Like setup, never echo an unexpected argument or broken private JSON.
    // Only the missing settings file means setup has not been saved.
    // https://nodejs.org/api/errors.html#errorpath
    console.error(error.code === 'ENOENT' && error.path === configPath
      ? 'No settings saved yet. Finish setup with\n' + command('setup')
      : error.code?.startsWith('ERR_PARSE_ARGS') ? 'Check models option names and required values.'
      : error instanceof SyntaxError ? 'Check the private settings JSON before retrying.'
      : error.message);
    process.exitCode = 1;
  }
} else if (operation === 'build') {
  const { values } = settings();
  const { modelReadiness, showModelReadiness } = await import('./model-readiness.mjs');
  // Native preview parses the same recurrence as schedule(); construction opens no connection.
  const { PgBoss } = await import('pg-boss');
  new PgBoss({}).previewSchedule(values.notifications.recoveryCron, { count: 1 });
  mkdirSync(values.workspace, { recursive: true });
  mkdirSync(join(appRoot, '.jobber-build'), { recursive: true });
  buildChannels(appRoot, values.connections, () => {
    const previous = existsSync(snapshotPath) ? readFileSync(snapshotPath, 'utf8') : null;
    const buildValues = buildSettings(values);
    writeFileSync(snapshotPath, `${JSON.stringify(buildValues, null, 2)}\n`);
    try {
      execute('node_modules/typescript/bin/tsc', []);
      execute('node_modules/eve/bin/eve.js', ['build', ...process.argv.slice(3)]);
      const nativeBuilt = { source: nativeSource(), ...inspectBuiltModels(buildValues.connections) };
      if (!isDeepStrictEqual(settings().values.connections, buildValues.connections))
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
} else if (operation === 'info' || operation === 'dev') {
  if (!existsSync(snapshotPath)) throw new Error(`Run ${command('build')} to resolve your settings before native inspection or development.`);
  execute('node_modules/eve/bin/eve.js', operation === 'info' ? ['info', '--json'] : ['dev', '--no-default-extensions', ...process.argv.slice(3)]);
} else if (['start', 'stop', 'status', 'connect', 'usage', 'remote-info'].includes(operation)) {
  const { operate } = await import('./runtime.mjs');
  await operate(operation, appRoot);
} else {
  throw new Error('Use setup, config, models, build, info, dev, start, connect, usage, status, remote-info, or stop. See README.md.');
}

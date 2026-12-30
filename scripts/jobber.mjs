import { command } from './setup-commands.mjs';
import { verifyEvePatch } from './check-eve-patch.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const operation = process.argv[2];
const terminalHelp = ['connect', 'usage', 'remote-info'].includes(operation) &&
  process.argv.length === 4 && ['-h', '--help'].includes(process.argv[3]);
const needsSettings = !['setup', 'uninstall'].includes(operation) && !terminalHelp;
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
if (['info', 'dev'].includes(operation)) verifyEvePatch(appRoot);
async function configuration() {
  const { modelReadiness } = await import('./model-readiness.mjs');
  const { providerKeys } = await import('../models/native.mjs');
  const { privateInput } = await import('../models/direct-endpoints.mjs');
  const models = readModelSettings();
  const { values: requested, sources } = settings();
  const built = existsSync(builtPath) ? JSON.parse(readFileSync(builtPath, 'utf8')) : null;
  const nativeBuilt = existsSync(nativeBuiltPath) ? JSON.parse(readFileSync(nativeBuiltPath, 'utf8')) : null;
  const { nativeSource } = await import('./build.mjs');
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
} else if (operation === 'uninstall') {
  const { uninstall } = await import('./uninstall.mjs');
  await uninstall(process.argv.slice(3));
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
  const { build } = await import('./build.mjs');
  const { lockActivation } = await import('./activation.mjs');
  const release = lockActivation();
  try { await build(); } finally { release(); }
} else if (operation === 'info' || operation === 'dev') {
  if (!existsSync(snapshotPath)) throw new Error(`Run ${command('build')} to resolve your settings before native inspection or development.`);
  const { execute } = await import('./build.mjs');
  execute('node_modules/eve/bin/eve.js', operation === 'info' ? ['info', '--json'] : ['dev', '--no-default-extensions', ...process.argv.slice(3)], operation === 'dev');
} else if (['start', 'stop', 'status', 'connect', 'usage', 'remote-info'].includes(operation)) {
  const { operate } = await import('./runtime.mjs');
  const { lockActivation } = await import('./activation.mjs');
  const release = ['start', 'stop'].includes(operation) && existsSync(home) ? lockActivation() : undefined;
  try { await operate(operation, appRoot); }
  finally { release?.(); }
} else {
  throw new Error('Use setup, config, models, build, info, dev, start, connect, usage, status, remote-info, stop, or uninstall. See README.md.');
}

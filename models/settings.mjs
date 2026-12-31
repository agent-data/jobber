import { readFileSync, lstatSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { checkPrivate, replacePrivate, withSave } from './private-files.mjs';
import { validateModelAdapter } from './native.mjs';

// Eve 1.27's portable syntax; availability/mapping remains provider-owned.
// https://eve.dev/docs/agent-config#reasoning-effort
export const reasoningLevels = ['provider-default', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh'];
export function modelDefaults() {
  return { deep: { followMain: true } };
}
export function modelSettingsPath() {
  if (process.env.JOBBER_HOME === '') throw new Error('JOBBER_HOME must name a directory.');
  return join(resolve(process.env.JOBBER_HOME ?? join(homedir(), '.jobber')), 'config.json');
}
function object(value, name) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${name} must be an object.`);
}
export function validateSelection(selection, name) {
  object(selection, name);
  const fields = ['provider', 'model', 'reasoning', 'speed', 'modelContextWindowTokens'];
  for (const key of Object.keys(selection)) {
    if (!fields.includes(key)) throw new Error(`${name}.${key} is an unrecognized model setting. Supported fields: ${fields.join(', ')}.`);
  }
  for (const field of ['provider', 'model', 'reasoning']) {
    if (typeof selection[field] !== 'string' || !selection[field].trim()) throw new Error(`${name}.${field} must be a nonempty string.`);
  }
  if (!reasoningLevels.includes(selection.reasoning)) throw new Error(`${name}.reasoning must use an Eve reasoning value: ${reasoningLevels.join(', ')}.`);
  if (selection.speed !== undefined && (selection.provider !== 'gateway' || !['standard', 'fast'].includes(selection.speed)))
    throw new Error(`${name}.speed accepts standard or fast on Gateway. For other connections choose an exact supported model ID.`);
  if (selection.modelContextWindowTokens !== undefined && (!Number.isInteger(selection.modelContextWindowTokens) || selection.modelContextWindowTokens <= 0)) {
    throw new Error(`${name}.modelContextWindowTokens must be a positive integer from authoritative provider/server metadata.`);
  }
  return { ...selection };
}
export function modelsFromSettings(saved) {
  try { return parseModelSettings(saved); }
  catch (cause) { throw new Error(`${modelSettingsPath()}: ${cause.message}`, { cause }); }
}
function parseModelSettings(saved) {
  object(saved, modelSettingsPath());
  if (!saved.models?.main) throw new Error('Choose a main model with npm run setup -- --provider PROVIDER --model MODEL.');
  object(saved.models, 'models');
  const main = validateSelection(saved.models.main, 'models.main');
  const deep = saved.models.deep;
  object(deep, 'models.deep');
  if (deep.followMain === true && Object.keys(deep).length !== 1) throw new Error('models.deep.followMain cannot be combined with an explicit selection.');
  const models = { main, deep: deep.followMain === true ? { followMain: true } : validateSelection(deep, 'models.deep') };
  const quick = saved.models.quick;
  if (quick !== undefined) {
    object(quick, 'models.quick');
    // Previous packages wrote a model-only value even without user intent.
    models.quick = Object.keys(quick).length === 1 && typeof quick.model === 'string' && quick.model.trim()
      ? { model: quick.model } : validateSelection(quick, 'models.quick');
  }
  return models;
}
export function readModelSettings() {
  return modelsFromSettings(JSON.parse(readFileSync(modelSettingsPath(), 'utf8')));
}
export function readRoleSelection(role) {
  if (!['main', 'deep'].includes(role)) throw new Error('Model role must be main or deep.');
  return modelSettingsReport(readModelSettings()).effective[role];
}
function quickOverride() {
  return process.env.JOBBER_QUICK_MODEL_SET === 'false' ? undefined : process.env.JOBBER_QUICK_MODEL;
}

// Setup needs the same decision before a first main model has been chosen.
export function quickSource(models, override = quickOverride()) {
  return override !== undefined ? 'JOBBER_QUICK_MODEL' : models?.quick ? 'models.quick' : 'main';
}

export function modelSettingsReport(models) {
  const override = quickOverride();
  let quick = !models.quick ? models.main : models.quick.provider ? models.quick : null;
  if (override !== undefined)
    quick = override.trim() ? { provider: 'openai', model: override, reasoning: 'provider-default' } : null;
  const quickIssue = override !== undefined
    ? 'JOBBER_QUICK_MODEL is blank. Remove the assignment or supply a direct OpenAI model ID and restart.'
    : 'Confirm the previous models.quick.model choice. Remove models.quick to follow main or specify its provider, model and reasoning.';
  return { saved: models, effective: { main: models.main, deep: models.deep.followMain === true ? models.main : models.deep, quick },
    quickSource: quickSource(models, override),
    ...(quick === null ? { quickIssue } : {}),
    legacyEnvironmentIgnored: ['JOBBER_MODEL_PROVIDER', 'JOBBER_MODEL', 'JOBBER_MODEL_REASONING', 'JOBBER_REVIEW_PROVIDER', 'JOBBER_REVIEW_MODEL', 'JOBBER_REVIEW_REASONING'].filter(name => process.env[name] !== undefined),
    scope: 'shared', applies: 'subsequent-turns', currentTurn: 'Keeps its selected model.',
    execution: 'Saved configuration only. Check model.started and provider results to verify actual use and routing.' };
}
// Eve discovers MCP and A2A even with no clients. Only a configured
// receiver or the terminal update grant belongs to the service. Keep []
// distinct from legacy absence. See docs/mcp.md#setup-and-running-services.
export function serviceConnection(item, legacyLine) {
  return item.channel === 'terminal' ||
    item.channel === 'telegram' && Boolean(item.telegram?.botId) ||
    item.channel === 'linq' && Boolean(item.linq || item.id === 'linq' && legacyLine);
}

export function buildSettings(values) {
  // Eve's Hindsight adapter uses the service address and bank. A new
  // memory process consumes the saved generation settings at launch.
  const { provider, model, reasoning, ...hindsight } = values.hindsight;
  // A postponed setup step cannot change receiver authority or force a restart.
  const connections = values.connections?.filter(item => serviceConnection(item, values.linq))
    .map(({ deferred, ...connection }) => connection);
  return { ...values, models: {}, hindsight, connections };
}

export function updateModelSettings(role, selection, reviewed) {
  if (!['main', 'deep'].includes(role)) throw new Error('Model role must be main or deep.');
  return updateSettings(saved => {
    const models = { ...modelDefaults(), ...saved.models };
    // Resolve omitted CLI options against the value protected by this write lock.
    const current = models[role];
    const next = typeof selection === 'function' ? selection(current) : selection;
    const usesMain = role === 'deep' && (current?.followMain || next.followMain);
    if (reviewed && (!isDeepStrictEqual(reviewed[role], current) ||
        (role === 'main' && !isDeepStrictEqual(reviewed.quick, models.quick)) ||
        (usesMain && !isDeepStrictEqual(reviewed.main, models.main))))
      throw new Error('The selection changed while the picker was open. Reopen it to review the saved choice.');
    models[role] = next.provider && current?.provider === next.provider && current.model === next.model
      ? { ...current, ...next } : next;
    return { ...saved, models };
  });
}
export function validateModelSettings(candidate, { review = false } = {}) {
  const after = modelsFromSettings(candidate);
  validateModelAdapter(after.main, review);
  if (after.deep.followMain !== true) validateModelAdapter(after.deep, review);
  return after;
}
export function updateSettings(prepare) {
  const path = modelSettingsPath();
  // Keep missing-installation diagnostics on config.json before attempting a lock.
  lstatSync(path);
  return withSave(dirname(path), () => {
    checkPrivate(path);
    const saved = JSON.parse(readFileSync(path, 'utf8'));
    // Validate the replacement, not the broken choice the user is correcting.
    // Isolate nested edits (including Telegram registration) from the comparison baseline.
    const candidate = prepare(structuredClone(saved));
    const report = modelSettingsReport(validateModelSettings(candidate));
    // Compare saved values, not JSON member order or resolved follow-main values.
    // Contract and Node comparison semantics: ../docs/model-controls.md.
    const changed = !isDeepStrictEqual(saved, candidate);
    if (changed) replacePrivate(path, JSON.stringify(candidate, null, 2) + '\n');
    return { status: changed ? 'saved' : 'unchanged', ...report,
      ...(candidate.models.importedFrom ? { importedFrom: candidate.models.importedFrom } : {}) };
  });
}

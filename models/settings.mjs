import { closeSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { nativeSelection } from './native.mjs';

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
export function modelSettingsReport(models) {
  const override = process.env.JOBBER_QUICK_MODEL_SET === 'false' ? undefined : process.env.JOBBER_QUICK_MODEL;
  let quick = !models.quick ? models.main : models.quick.provider ? models.quick : null;
  if (override !== undefined)
    quick = override.trim() ? { provider: 'openai', model: override, reasoning: 'provider-default' } : null;
  const quickIssue = override !== undefined
    ? 'JOBBER_QUICK_MODEL is blank. Remove the assignment or supply a direct OpenAI model ID and restart.'
    : 'Confirm the previous models.quick.model choice. Remove models.quick to follow main or specify its provider, model and reasoning.';
  return { saved: models, effective: { main: models.main, deep: models.deep.followMain === true ? models.main : models.deep, quick },
    quickSource: override !== undefined ? 'JOBBER_QUICK_MODEL' : models.quick ? 'models.quick' : 'main',
    ...(quick === null ? { quickIssue } : {}),
    legacyEnvironmentIgnored: ['JOBBER_MODEL_PROVIDER', 'JOBBER_MODEL', 'JOBBER_MODEL_REASONING', 'JOBBER_REVIEW_PROVIDER', 'JOBBER_REVIEW_MODEL', 'JOBBER_REVIEW_REASONING'].filter(name => process.env[name] !== undefined),
    scope: 'shared', applies: 'subsequent-turns', currentTurn: 'Keeps its selected model.',
    execution: 'Saved configuration only. Check model.started and provider results to verify actual use and routing.' };
}
export function buildSettings(values) {
  return { ...values, models: {} };
}

// Exclusive create serializes Jobber's CLI/tool writers; same-directory rename
// publishes complete JSON to readers. No daemon, polling, or session store.
// https://nodejs.org/api/fs.html#file-system-flags ; https://nodejs.org/api/fs.html#fsrenamesyncoldpath-newpath
export function updateModelSettings(role, selection) {
  if (!['main', 'deep'].includes(role)) throw new Error('Model role must be main or deep.');
  return updateSettings(saved => {
    const models = { ...modelDefaults(), ...saved.models };
    // Resolve omitted CLI options against the value protected by this write lock.
    const current = models[role];
    const next = typeof selection === 'function' ? selection(current) : selection;
    models[role] = next.provider && current?.provider === next.provider && current.model === next.model
      ? { ...current, ...next } : next;
    return { ...saved, models };
  });
}
export function validateModelSettings(candidate) {
  const after = modelsFromSettings(candidate);
  nativeSelection(after.main);
  if (after.deep.followMain !== true) nativeSelection(after.deep);
  return after;
}
export function updateSettings(prepare) {
  const path = modelSettingsPath();
  const lock = `${path}.model-update`;
  let fd;
  try { fd = openSync(lock, 'wx', statSync(path).mode & 0o777); }
  catch (error) {
    if (error.code === 'EEXIST') throw new Error(`Another model update owns ${lock}, or its process was interrupted. Let it finish; inspect that file before retrying an interrupted update.`, { cause: error });
    throw error;
  }
  let renamed = false;
  try {
    const saved = JSON.parse(readFileSync(path, 'utf8'));
    // Validate the replacement, not the broken choice the user is correcting.
    // Isolate nested edits (including Telegram registration) from the comparison baseline.
    const candidate = prepare(structuredClone(saved));
    const report = modelSettingsReport(validateModelSettings(candidate));
    // Compare saved values, not JSON member order or resolved follow-main values.
    // Contract and Node comparison semantics: ../docs/model-controls.md.
    const changed = !isDeepStrictEqual(saved, candidate);
    if (changed) {
      writeFileSync(fd, JSON.stringify(candidate, null, 2) + '\n', { flush: true });
      closeSync(fd); fd = undefined;
      renameSync(lock, path); renamed = true;
    }
    return { status: changed ? 'saved' : 'unchanged', ...report,
      ...(candidate.models.importedFrom ? { importedFrom: candidate.models.importedFrom } : {}) };
  } finally {
    if (fd !== undefined) closeSync(fd);
    if (!renamed) unlinkSync(lock);
  }
}

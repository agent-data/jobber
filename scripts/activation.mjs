import { createHmac, hkdfSync, randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { providerKeys } from '../models/native.mjs';
import { buildSettings } from '../models/settings.mjs';
import { acquireLock, checkPrivate } from '../models/private-files.mjs';
import { configuredDestinations, destinationCredentials } from '../notifications/destination.mjs';
import { telegramKeys } from './telegram-account.mjs';
import { linqInputs } from './linq-settings.mjs';
import { generationEnvironment } from './managed-memory.mjs';
import { ownedProcess } from './process-identity.mjs';
import { eveEnvironment, home, memoryKey } from './settings.mjs';

export const receiptPath = join(home, 'runtime.json');
export const activationTarget = Symbol('private launch comparison');
// Invalid JSON can include private input in Node's diagnostics. Never
// mistake an unreadable ownership record for a missing installation.
export function readOwnership(path) {
  checkPrivate(path);
  try {
    const record = JSON.parse(readFileSync(path, 'utf8'));
    if (record && typeof record === 'object' && !Array.isArray(record)) return record;
  } catch (error) {
    if (error.code === 'ENOENT') return;
  }
  throw new Error('Cannot read the private ownership record. Inspect ' + path + ' before retrying.');
}
export function runtimeRecord() {
  const record = readOwnership(receiptPath);
  if (!record) return;
  if (record.home !== home || typeof record.appRoot !== 'string' || resolve(record.appRoot) !== resolve(import.meta.dirname, '..'))
    throw new Error('Use the application and home recorded for this installation.');
  return record;
}

export function lockActivation() {
  return acquireLock(home, 'activation.lock', 'Jobber is applying a change. Wait for it to finish and retry.');
}

// Private input equality only. This never proves account access or process
// ownership. See docs/storage.md#changing-a-running-installation.
function compareWith(password, salt) {
  const key = hkdfSync('sha256', password, salt, 'jobber/launch-comparison/v1', 32);
  return (...inputs) => createHmac('sha256', key).update(JSON.stringify(inputs)).digest('base64url');
}

export function memoryAccess(hindsight, password, salt, key = memoryKey(hindsight.url)) {
  return compareWith(password, salt)('memory access', hindsight.mode, hindsight.url, key);
}

export function launchInputs(values, env, password, salt = randomBytes(16).toString('hex')) {
  const tag = compareWith(password, salt);
  const chat = {};
  for (const [provider, key] of Object.entries(providerKeys)) {
    const custom = provider === 'openai' && env.JOBBER_OPENAI_BASE_URL;
    const token = custom ? env.JOBBER_OPENAI_API_KEY : env[key];
    const base = custom || env[key.replace(/_API_KEY$/, '_BASE_URL')];
    if (token?.trim()) chat[provider] = tag('chat', provider, base || null, token);
  }
  const build = buildSettings(values);
  const { hindsight } = values;
  const { connections, linq } = build;
  const receiverNames = new Set(configuredDestinations({ ...values.notifications, connections, linq })
    .flatMap(destinationCredentials));
  for (const { id, channel, telegram } of connections) {
    const names = channel === 'linq' ? Object.values(linqInputs(id)) :
      channel === 'telegram' ? telegramKeys(id, telegram?.mode) : [];
    for (const name of names) receiverNames.add(name);
  }
  const generation = hindsight.mode === 'managed' ? tag('generation', hindsight.provider,
    Object.entries(generationEnvironment(hindsight)).filter(([name]) => name.startsWith('HINDSIGHT_API_')).sort()) : undefined;
  return { salt, chat, generation, build: tag('build', build),
    access: memoryAccess(hindsight, password, salt, env.HINDSIGHT_API_KEY),
    receivers: tag('receivers', [...receiverNames].sort().map(name => [name, process.env[name]])),
    quick: tag('quick', env.JOBBER_QUICK_MODEL_SET, env.JOBBER_QUICK_MODEL),
    search: tag('search', env.AGENT_DATA_BASE_URL, env.AGENT_DATA_API_KEY) };
}

export function connectionPassword() {
  const path = join(home, 'connection.json');
  checkPrivate(path);
  if (!existsSync(path)) throw new Error('Restore the private connection.json used to launch Jobber.');
  const { password } = JSON.parse(readFileSync(path, 'utf8'));
  if (typeof password !== 'string' || !password.trim()) throw new Error('Restore the private connection.json used to launch Jobber.');
  return password;
}

// The wizard and structured controls approve the same whole change. Never
// compare a selected connection with the launch shell or a list of key names.
export function activation(record, values, models, credentials = {}) {
  const active = record.inputs;
  const target = { startedAt: record.startedAt };
  const result = nextAction => ({ nextAction, [activationTarget]: target });
  if (record.state !== 'ready' || ![record.eve, record.scheduler, record.postgres].every(
    service => service?.process && ownedProcess(service.process, receiptPath)) ||
    record.foreground && !ownedProcess(record.foreground, receiptPath)) return result('review');
  if (!active) return result('restart-jobber');
  const requested = launchInputs(values, eveEnvironment(values.hindsight), connectionPassword(), active.salt);
  target.inputs = requested;
  const changed = ['build', 'access', 'search', 'quick', 'receivers'].some(key => requested[key] !== active[key]);
  const unavailable = provider => !requested.chat[provider] || requested.chat[provider] !== active.chat[provider];
  const needsAccount = Object.values(models).some(selection => selection &&
    (selection.provider === 'chatgpt' ? !record.chatgptSelected : unavailable(selection.provider)));
  // A later model change can select a direct account used only by memory
  // today. Compare every edited direct key, even after switching chat away.
  const replacement = Object.entries(credentials).some(([name, source]) => {
    if (source !== 'entered') return false;
    // Covered independently by search, access and generation. Retain the
    // conservative restart for receiver edits and unrecognized inputs.
    if (['AGENT_DATA_API_KEY', 'HINDSIGHT_API_KEY', 'HINDSIGHT_API_LLM_API_KEY'].includes(name)) return false;
    const provider = Object.keys(providerKeys).find(route => providerKeys[route] === name);
    return !provider || unavailable(provider);
  });
  if (changed || needsAccount || replacement) return result('restart-jobber');
  if (values.hindsight.mode === 'managed' && (requested.generation !== active.generation || record.memoryIssue ||
      !ownedProcess(record.hindsight.process, receiptPath))) return result('restart-hindsight');
  return result('save');
}

export function sameApproval(previous, current) {
  return previous.nextAction === current.nextAction &&
    isDeepStrictEqual(previous[activationTarget], current[activationTarget]);
}

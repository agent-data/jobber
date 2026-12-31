import { createHmac, hkdfSync, randomBytes } from 'node:crypto';
import { connectionPassword, receiptPath } from './runtime-record.mjs';
import { isDeepStrictEqual } from 'node:util';
import { memoryProviders, providers, connectionIdentity } from '../models/connections.mjs';
import { buildSettings } from '../models/settings.mjs';
import { acquireLock } from '../models/private-files.mjs';
import { configuredDestinations, destinationCredentials } from '../notifications/destination.mjs';
import { telegramKeys } from './telegram-account.mjs';
import { linqInputs } from './linq-settings.mjs';
import { generationEnvironment } from './managed-memory.mjs';
import { ownedProcess } from './process-identity.mjs';
import { eveEnvironment, home, memoryKey } from './settings.mjs';

export { connectionPassword, readOwnership, receiptPath, runtimeRecord } from './runtime-record.mjs';
export const activationTarget = Symbol('private launch comparison');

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

export function launchInputs(values, env, password, salt = randomBytes(16).toString('hex'), resolved) {
  const tag = compareWith(password, salt);
  const chat = {};
  // Include every usable launch choice. The owner can select a different
  // one later without restarting. Account credentials never enter config.
  for (const { id, key, optionalKey, required } of Object.values(providers)) {
    if (id === 'chatgpt' || required.some(name => !env[name]?.trim())) continue;
    const custom = id === 'openai' && env.JOBBER_OPENAI_BASE_URL;
    const input = name => env[custom ? 'JOBBER_' + name : name];
    const token = key && input(key);
    if (key && !optionalKey && !token?.trim()) continue;
    chat[id] = tag('chat', connectionIdentity(id, input), token || null);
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
  const memory = memoryProviders[hindsight.provider];
  const usesGeneration = name => name.startsWith('HINDSIGHT_API_') ||
    memory?.cloud && memory.fields.includes(name) ||
    memory?.nativeAuth && (memory.key === name || memory.fields.includes(name));
  const generation = hindsight.mode === 'managed' ? tag('generation', hindsight.provider,
    Object.entries(generationEnvironment(hindsight, resolved)).filter(([name]) => usesGeneration(name)).sort()) : undefined;
  return { salt, chat, generation, build: tag('build', build),
    access: memoryAccess(hindsight, password, salt, env.HINDSIGHT_API_KEY),
    receivers: tag('receivers', [...receiverNames].sort().map(name => [name, process.env[name]])),
    quick: tag('quick', env.JOBBER_QUICK_MODEL_SET, env.JOBBER_QUICK_MODEL),
    search: tag('search', env.AGENT_DATA_BASE_URL, env.AGENT_DATA_API_KEY) };
}

// The wizard and structured controls approve the same whole change. Never
// compare a selected connection with the launch shell or a list of key names.
export function activation(record, values, models, credentials = {}, resolved) {
  const active = record.inputs;
  const target = { startedAt: record.startedAt };
  const result = nextAction => ({ nextAction, [activationTarget]: target });
  if (record.state !== 'ready' || ![record.eve, record.scheduler, record.postgres].every(
    service => service?.process && ownedProcess(service.process, receiptPath)) ||
    record.foreground && !ownedProcess(record.foreground, receiptPath)) return result('review');
  if (!active) return result('restart-jobber');
  const requested = launchInputs(values, eveEnvironment(values.hindsight), connectionPassword(), active.salt, resolved);
  target.inputs = requested;
  const changed = ['build', 'access', 'search', 'quick', 'receivers'].some(key => requested[key] !== active[key]);
  const unavailable = provider => !requested.chat[provider] || requested.chat[provider] !== active.chat[provider];
  const needsAccount = Object.values(models).some(selection => selection &&
    (selection.provider === 'chatgpt' ? !record.chatgptSelected : unavailable(selection.provider)));
  // A later model change can select a direct account used only by memory
  // today. Compare every edited direct key, even after switching chat away.
  const memory = memoryProviders[values.hindsight.provider];
  const replacement = Object.entries(credentials).some(([name, source]) => {
    if (source !== 'entered') return false;
    // Covered independently by search, access and generation. Retain the
    // conservative restart for receiver edits and unrecognized inputs.
    if (['AGENT_DATA_API_KEY', 'HINDSIGHT_API_KEY', 'HINDSIGHT_API_LLM_API_KEY', 'HINDSIGHT_API_LLM_BASE_URL',
      'HINDSIGHT_API_LLAMACPP_MODEL_PATH'].includes(name)) return false;
    if ((memory?.nativeAuth || memory?.generationOnly) && memory.key === name) return false;
    if (memory?.memoryFields.includes(name)) return false;
    const uses = Object.values(providers).filter(route => route.key === name || route.fields.includes(name));
    return !uses.length || uses.some(({ id }) => requested.chat[id] !== active.chat[id]);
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

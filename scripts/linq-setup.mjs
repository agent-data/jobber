import { hash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { isCancel, select } from '@clack/prompts';
import { updateSettings } from '../models/settings.mjs';
import { configuredLinqChat } from '../notifications/destination.mjs';
import { directChat, linqClient, matchingChats } from '../notifications/linq-chats.mjs';
import { home, readSettingsFile } from './settings.mjs';
import { command, ownerCommand, reviewCommand } from './setup-commands.mjs';
import { selectedConnections } from './connections.mjs';
import { e164, linqInputs } from './linq-settings.mjs';

const runtimePath = join(home, 'runtime.json');
const read = file => existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
const blocked = (next, missing = []) => ({ ready: false, missing, next });
const fingerprint = value => hash('sha256', value);
const opaqueId = () => randomBytes(16).toString('hex');
const legacyState = () => read(join(home, 'linq-enrollment.json'));
const privateStep = id => 'To choose privately, select Repair a saved connection, then ' + id +
  '. Open setup in your terminal with\n' + ownerCommand(home);
const chooseChat = id => blocked('Several chats are configured for this line. ' + privateStep(id));
const selected = { ready: true, missing: [], next: 'Start Jobber to connect the selected direct conversation.' };
const firstText = 'After startup, check the listener or verify manual forwarding before texting. Reopen setup for the live connection check.';

export function inspectLinqSetup(id = 'linq', {
  config = readSettingsFile(), retained = selectedConnections(config).some(entry => entry.id === id),
} = {}) {
  const names = linqInputs(id);
  const manual = process.env[names.secret]?.trim();
  const resume = retained
    ? 'To finish this line, review and repeat with --apply after approval.\n' + reviewCommand + ' --repair ' + id
    : 'Keep --channel ' + id + ' in your review and approved --apply.';
  const prior = config.connections?.find(item => item.id === id)?.linq;
  const saved = prior ?? (id === 'linq' && config.linq);
  const missing = [names.key, ...(saved?.ownerId ? [] : [names.phone])].filter(name => !process.env[name]?.trim());
  if (missing.length) return blocked((manual ? 'Keep your manual listener. ' : '') +
    'Enter ' + missing.join(', ') + ' privately. ' + resume, missing);
  const invalid = [names.phone, names.line].filter(name => process.env[name] && !e164(process.env[name]));
  if (invalid.length) return blocked('Enter each number with a plus sign, country code and digits only. ' + resume, invalid);
  if (configuredLinqChat(config.notifications, saved).ambiguous) return chooseChat(id);
  if (prior && prior.manual === Boolean(manual) && matches(prior, names)) return prior.pendingId ? blocked(firstText) : selected;
  return blocked((manual ? 'Keep your manual webhook. ' : '') + 'Select the direct conversation. ' + resume);
}

function matches(prior, names) {
  return prior.keyHash === fingerprint(process.env[names.key] || '') &&
    (!process.env[names.line] || process.env[names.line] === prior.line) &&
    (!process.env[names.phone] || prior.phoneHash === fingerprint(process.env[names.phone]));
}

async function pick(message, options) {
  const answer = await select({ message, options, output: process.stderr });
  return isCancel(answer) ? undefined : answer;
}

// Valid previous choices are exact conversation references, never the latest
// chat. No chat creation, contact changes, message reads or test text.
export async function prepareLinqSetup(id = 'linq', { interactive = false, accounts = new Map() } = {}) {
  const names = linqInputs(id);
  const inspection = inspectLinqSetup(id);
  interactive &&= Boolean(process.stdin.isTTY && process.stderr.isTTY);
  if (inspection.missing.some(name => name !== names.phone || !interactive || process.env[name])) return inspection;
  if ((read(runtimePath)?.state ?? 'stopped') !== 'stopped') return blocked(`Run ${command('stop')} before setting up Linq.`);
  const saved = readSettingsFile();
  const entry = selectedConnections(saved).find(item => item.channel === 'linq' && item.id === id);
  if (!entry) return blocked('Choose this Linq connection during setup first.');
  const prior = entry.linq ?? (id === 'linq' ? saved.linq : null);
  const explicit = configuredLinqChat(saved.notifications, prior);
  if (explicit.ambiguous && !interactive) return chooseChat(id);
  const phone = process.env[names.phone] || undefined;
  const key = process.env[names.key];
  const manual = Boolean(process.env[names.secret]?.trim());
  if (prior?.manual && !manual) return blocked('Restore your private webhook secret before repairing this manual connection.');
  let step = 'assigned lines';
  try {
    const client = linqClient(key);
    if (!accounts.has(key)) accounts.set(key, client.phoneNumbers.list());
    const { phone_numbers: lines } = await accounts.get(key);
    if (!lines.length) return blocked('No assigned lines found. Check your Linq account and API key.');
    let line = process.env[names.line] || prior?.line || (lines.length === 1 && lines[0].phone_number);
    if (!line && interactive) line = await pick('Which Linq line should ' + id + ' use?', lines.map(row =>
      ({ value: row.phone_number, label: row.phone_number, hint: row.line_status ?? row.reputation?.state })));
    const numberId = lines.find(item => item.phone_number === line)?.id;
    if (!numberId || !e164(line) || line === phone) return blocked(
      'Choose an assigned line different from your phone. ' + privateStep(id), [names.line]);
    const sameLine = prior?.line === line && (!prior.numberId || numberId === prior.numberId);
    if (prior && !sameLine) return blocked('Remove the previous Linq connection before selecting a different line.');
    step = 'direct conversation';
    const legacy = !explicit.ambiguous && id === 'linq' && saved.linq && legacyState()?.proof;
    const expected = { line, phone, ownerId: prior?.ownerId };
    const chatId = explicit.chatId ?? (legacy?.line === line && legacy.ownerId === prior?.ownerId ? legacy.chatId : undefined);
    let choice;
    if (chatId) {
      choice = directChat(await client.chats.retrieve(chatId), expected);
      if (!choice || choice.chatId !== chatId)
        return blocked('The saved conversation no longer matches. Check your account or remove and select the connection again.');
    } else {
      const chats = await matchingChats(client.chats.listChats({ from: line, ...(phone && { to: phone }) }), expected,
        { all: interactive, retrieve: chat => client.chats.retrieve(chat) });
      if (!explicit.ambiguous && chats.length === 1 && (phone || prior?.ownerId)) choice = chats[0];
      else if (chats.length && interactive)
        choice = await pick('Which direct chat should receive your updates?', chats.map(chat =>
          ({ value: chat, label: chat.phone, hint: chat.chatId })));
      if (!choice && (chats.length || !phone || prior?.ownerId))
        return blocked('Choose your direct chat or enter the intended phone. ' + privateStep(id));
    }
    const phoneHash = fingerprint(choice?.phone ?? phone);
    const linq = { line, numberId, keyHash: fingerprint(key), phoneHash, manual,
      selectedAt: prior?.chatId === choice?.chatId && prior?.phoneHash === phoneHash ? prior.selectedAt : new Date().toISOString(),
      ...(choice ? { ownerId: choice.ownerId, chatId: choice.chatId } :
        { pendingId: prior?.pendingId && prior.phoneHash === phoneHash ? prior.pendingId : opaqueId() }) };
    const registration = id === 'linq' ? undefined : entry.registration ?? opaqueId();
    step = 'saved settings';
    updateSettings(current => {
      const connections = selectedConnections(current);
      const existing = connections.find(item => item.id === id);
      if (!isDeepStrictEqual(existing, entry) || !isDeepStrictEqual(current.linq, saved.linq) ||
          !isDeepStrictEqual(configuredLinqChat(current.notifications, prior), explicit))
        throw new Error('Settings changed during Linq setup. Review again.');
      const replacement = { ...entry, linq, ...(registration && { registration }) };
      const candidate = { ...current, connections: connections.map(item => item.id === id ? replacement : item) };
      if (id === 'linq') candidate.linq = null;
      selectedConnections(candidate);
      return candidate;
    });
    if (interactive) console.error('Selected ' + id + ' on ' + line + '.');
    if (!choice) return blocked(firstText);
    return selected;
  } catch (error) {
    if (step === 'saved settings') return blocked('Cannot save this Linq choice. Check for a duplicate line or concurrent settings change and repeat setup.');
    return blocked('Linq could not check ' + step + (Number.isInteger(error.status) ? ' (HTTP ' + error.status + ')' : '') +
      '. Check your connection, key and SDK header settings. Repeat setup.');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  if (!process.stdin.isTTY || !process.stderr.isTTY || process.argv.includes('--json')) {
    console.error('Use your own terminal after selecting a Linq connection.');
    process.exitCode = 1;
  } else console.error((await prepareLinqSetup(process.argv[2], { interactive: true })).next);
}

// Preserve the original preview's guided proof and separately managed webhook.
export function managedEnrollment(enrollment) {
  if (!enrollment) return null;
  const state = legacyState();
  if (!state && process.env.LINQ_WEBHOOK_SECRET?.trim()) return null;
  const saved = readSettingsFile().linq;
  if (!state?.proof || !matches(state, linqInputs()) || process.env.LINQ_WEBHOOK_SECRET?.trim() ||
      saved?.ownerId !== enrollment.ownerId || saved?.line !== enrollment.line ||
      state.proof.ownerId !== enrollment.ownerId || state.proof.line !== enrollment.line)
    throw new Error(`The built Linq connection does not match private setup. Check your credentials and repeat ${command('setup')}.`);
  return state.proof;
}

export async function linqReadiness() {
  if (!selectedConnections(readSettingsFile()).some(item => item.channel === 'linq')) return blocked(`Run ${command('setup')} and choose Linq.`);
  const { status } = await import('./runtime.mjs');
  const current = await status();
  if (current.state !== 'ready' || !current.connections.some(item => item.channel === 'linq' && item.conversation === 'listener connected'))
    return blocked(`Check ${command('status')} for the Linq listener and Jobber services.`);
  return { ready: true, missing: [], next: 'Send a new direct message. Check for a reply.' };
}

export function subscriptionClient(listener) {
  const key = process.env[listener?.keyName ?? 'LINQ_API_KEY'];
  if (!key || (listener?.keyHash ?? legacyState()?.keyHash) !== fingerprint(key))
    throw new Error(`Restore the original Linq key before verifying removal. Then run ${command('stop')}.`);
  return linqClient(key).webhookSubscriptions;
}

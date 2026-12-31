import { hash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { password } from '@clack/prompts';
import { ask, cancel, channelCheck, chooseExplicit, output, field, prose, say, section } from './setup-prompts.mjs';
import { updateSettings } from '../models/settings.mjs';
import { configuredLinqChat } from '../notifications/destination.mjs';
import { directChat, linqClient, matchingChats } from '../notifications/linq-chats.mjs';
import { home, readSettingsFile } from './settings.mjs';
import { command, ownerCommand, reviewCommand } from './setup-commands.mjs';
import { connectionChanges, selectedConnections } from './connections.mjs';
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
const withdrawn = { ready: true, missing: [], next: 'Updates are off. Conversation setup stays separate.' };
const firstText = 'After startup, check the listener or verify manual forwarding before texting. Reopen setup for the live connection check.';

export function inspectLinqSetup(id = 'linq', {
  config = readSettingsFile(), retained = selectedConnections(config).some(entry => entry.id === id),
} = {}) {
  const names = linqInputs(id);
  const manual = process.env[names.secret]?.trim();
  const resume = retained
    ? 'To finish this line, review and repeat with --apply after approval.\n' + reviewCommand + ' --repair ' + id
    : 'Keep --channel ' + id + ' in your review and approved --apply.';
  const entry = config.connections?.find(item => item.id === id);
  const prior = entry?.linq;
  const saved = prior ?? (id === 'linq' && config.linq);
  const missing = [names.key, ...(saved?.ownerId || saved?.pendingId ? [] : [names.phone])].filter(name => !process.env[name]?.trim());
  if (missing.length) return blocked((manual ? 'Keep your manual listener. ' : '') +
    'Enter ' + missing.join(', ') + ' privately. ' + resume, missing);
  const invalid = [names.phone, names.line].filter(name => process.env[name] && !e164(process.env[name]));
  if (invalid.length) return blocked('Enter each number with a plus sign, country code and digits only. ' + resume, invalid);
  const current = prior && prior.manual === Boolean(manual) && matches(prior, names);
  if (entry?.updates === false && (current || !prior && saved)) return withdrawn;
  if (configuredLinqChat(config.notifications, saved).ambiguous) return chooseChat(id);
  if (current) return prior.pendingId ? blocked(firstText) : selected;
  return blocked((manual ? 'Keep your manual webhook. ' : '') + 'Select the direct conversation. ' + resume);
}

function matches(prior, names) {
  return prior.keyHash === fingerprint(process.env[names.key] || '') &&
    (!process.env[names.line] || process.env[names.line] === prior.line) &&
    (!process.env[names.phone] || prior.phoneHash === fingerprint(process.env[names.phone]));
}

// Keep read results only inside the current setup. A failed request is never
// cached. @linqapp/sdk 0.47.1 otherwise retries automatically (docs/linq.md).
async function lookup(key, expected, accounts, interactive, description, read) {
  const cached = accounts.get(key);
  if (cached?.has(expected)) return cached.get(expected);
  async function request(signal) {
    const timeout = AbortSignal.timeout(15000);
    return read(linqClient(key), { signal: signal ? AbortSignal.any([signal, timeout]) : timeout, maxRetries: 0 });
  }
  const result = interactive ? await channelCheck(description, request) : await request();
  if (!accounts.has(key)) accounts.set(key, new Map());
  accounts.get(key).set(expected, result);
  return result;
}

const later = ['later', 'Set up later'];
async function ownerPhone() {
  prose('\nWhat number should Jobber text when it has an update for you?');
  prose('Enter the number you text from. Jobber will check direct chats with that number.');
  prose('\nAlready texted Jobber on this line? Choose an existing conversation.');
  prose('Leave blank for that option or to set up Linq later.');
  say('');
  const number = await ask(password({ output, message: 'Your mobile number (include + and country code)',
    validate: value => value && !e164(value) ? 'Use +, country code and digits only.' : undefined }));
  if (number) return number;
  const action = await chooseExplicit('Linq can list participants on this line without reading messages.', [
    ['browse', 'Choose an existing conversation'], later,
  ]);
  return action === 'browse' ? undefined : null;
}

// The wizard and structured apply stage one verified selection. Only the
// standalone picker writes here, against the same account it just checked.
export async function prepareLinqSetup(id = 'linq', { interactive = false, accounts = new Map(),
  config = readSettingsFile(), inputs } = {}) {
  const entry = selectedConnections(config).find(item => item.channel === 'linq' && item.id === id);
  const names = linqInputs(id);
  interactive &&= Boolean(process.stdin.isTTY && process.stderr.isTTY);
  const inspection = inspectLinqSetup(id, { config });
  if (!inputs && inspection.missing.some(name => name !== names.phone || !interactive || process.env[name])) return inspection;
  if (!entry) return blocked('Choose this Linq connection during setup first.');
  const prior = entry.linq ?? (id === 'linq' ? config.linq : null);
  const explicit = configuredLinqChat(config.notifications, prior);
  if (explicit.ambiguous && !interactive) return chooseChat(id);
  const manual = Boolean(process.env[names.secret]?.trim());
  if (prior?.manual && !manual) return blocked('Restore your private webhook secret before repairing this manual connection.');
  let key = process.env[names.key];
  let phone = process.env[names.phone] || undefined;
  let line = process.env[names.line] || prior?.line;
  const legacy = !explicit.ambiguous && id === 'linq' && config.linq && legacyState()?.proof;
  const chatId = explicit.chatId ?? (legacy?.line === line && legacy?.ownerId === prior?.ownerId ? legacy?.chatId : undefined);
  if (!interactive && !phone && !chatId)
    return blocked('Enter the phone you text from or choose an existing chat. ' + privateStep(id), [names.phone]);
  let browse = false;
  let step = 'assigned lines';
  if (inputs) {
    section('Connect Linq' + (id === 'linq' ? '' : ' · ' + id));
    field('Get your API token at ', 'https://dashboard.linqapp.com/api-tooling');
    say('');
  }
  if (interactive) {
    if (chatId) prose('Jobber will check the assigned numbers and your saved direct chat with Linq.');
    else if (phone) prose('Jobber will check the assigned numbers and direct chats with your supplied phone number.');
    else prose('Jobber will ask before listing participants on the line. It checks no message history.');
    if (inputs && key) {
      const action = await chooseExplicit('Find your Linq numbers with the existing token?', [
        ['reuse', 'Check assigned numbers with Linq'], ['replace', 'Use a different token'], later,
      ]);
      if (action === 'later') return blocked('Set up later');
      if (action === 'replace') key = undefined;
    }
  }
  for (;;) {
    if (!key && inputs) {
      if (inputs.source(names.api) === 'environment')
        return blocked('Update ' + names.api + ' in your shell and retry.');
      const sharing = config.connections.find(item => item.id !== id && item.linq && linqInputs(item.id).key === names.api);
      if (sharing) return blocked('This token is shared with ' + sharing.id + '. Give that line its own key before replacing the shared one.');
      prose('\nPress Enter to find your Linq numbers, or leave blank to set up later.');
      say('');
      const entered = await inputs.collect(names.api, { message: 'Linq API token', optional: true, replace: true });
      if (entered === false) throw cancel;
      if (!entered) return blocked('Set up later');
      key = process.env[names.api];
    }
    try {
      step = 'assigned numbers';
      const lines = await lookup(key, 'numbers', accounts, interactive, 'Finding your Linq numbers',
        async (client, options) => {
          const { phone_numbers } = await client.phoneNumbers.list(options);
          if (!Array.isArray(phone_numbers) || !phone_numbers.every(row => row.id && e164(row.phone_number)))
            throw new Error('incomplete');
          return phone_numbers.map(({ id, phone_number }) => ({ id, phone_number }));
        });
      if (!lines.length) {
        accounts.delete(key);
        if (!inputs) return blocked('No assigned lines found. Check your Linq account and API key.');
        const action = await chooseExplicit('No assigned numbers found on this Linq account.', [
          ['retry', 'Retry after adding a number'], ['replace', 'Use a different token'], later,
        ]);
        if (action === 'later') return blocked('Set up later');
        if (action === 'replace') key = undefined;
        continue;
      }
      if (!line && lines.length === 1) line = lines[0].phone_number;
      if (!line && interactive) {
        line = await chooseExplicit('Which Linq number should Jobber use?', [
          ...lines.map(row => [row.phone_number, row.phone_number]), later,
        ]);
        if (line === 'later') return blocked('Set up later');
      }
      const numberId = lines.find(item => item.phone_number === line)?.id;
      if (!numberId) return blocked('Choose an assigned line. ' + privateStep(id), [names.line]);
      if (prior && (prior.line !== line || prior.numberId && prior.numberId !== numberId))
        return blocked('Remove the previous Linq connection before selecting a different line.');
      if (config.connections.some(other => other.id !== id && (other.linq?.line === line || other.linq?.numberId === numberId)) ||
          id !== 'linq' && config.linq?.line === line) return blocked('This line is already selected. Repair its existing connection.');
      if (interactive) say('Jobber’s Linq number  ' + line);
      if (inputs) prose('\nAnyone who reaches this line can ask Jobber to use your files and run commands.');
      // An owner ID can narrow the results locally, but only a phone or
      // selected chat can narrow the provider request. See docs/linq.md.
      if (!phone && !chatId && !browse) {
        phone = await ownerPhone();
        if (phone === null) return blocked('Set up later');
        browse = !phone;
      }
      if (line === phone || phone && !e164(phone)) {
        if (inputs && !process.env[names.phone]) {
          prose('Enter your own mobile number, different from Jobber’s number.');
          phone = undefined;
          browse = false;
          continue;
        }
        return blocked('Use your own number with + and country code, different from the assigned line.', [names.phone]);
      }
      step = 'direct conversation';
      const expected = { line, phone, ownerId: prior?.ownerId };
      let choice;
      if (chatId) {
        choice = await lookup(key, JSON.stringify([expected, chatId]), accounts, interactive, 'Checking the selected Linq conversation',
          async (client, options) => {
            const match = directChat(await client.chats.retrieve(chatId, options), expected);
            if (match?.chatId !== chatId) throw new Error('unverified');
            return match;
          });
      } else {
        const chats = await lookup(key, JSON.stringify(expected), accounts, interactive, 'Checking Linq conversations', (client, options) =>
          matchingChats(client.chats.listChats({ from: line, ...(phone && { to: phone }), limit: 100 }, options), expected,
            { all: interactive, retrieve: chat => client.chats.retrieve(chat, options) }));
        if (phone && !explicit.ambiguous && chats.length === 1) choice = chats[0];
        else if (chats.length && interactive) {
          const answer = await chooseExplicit('Which direct chat should receive your updates?', [
            ...chats.map(chat => [chat.chatId, chat.phone + ' · ' + chat.chatId]), later,
          ]);
          if (answer === 'later') return blocked('Set up later');
          choice = chats.find(chat => chat.chatId === answer);
        }
        if (!choice && browse && inputs) {
          if (await chooseExplicit('No direct chats found.', [['phone', 'Enter your mobile number'], later]) === 'later')
            return blocked('Set up later');
          phone = undefined;
          browse = false;
          continue;
        }
        if (!choice && (chats.length || !phone || prior?.ownerId))
          return blocked('Choose your direct chat or enter the intended phone. ' + privateStep(id));
      }
      const phoneHash = fingerprint(choice?.phone ?? phone);
      const linq = { line, numberId, keyHash: fingerprint(key), phoneHash, manual,
        selectedAt: prior?.chatId === choice?.chatId && prior?.phoneHash === phoneHash ? prior.selectedAt : new Date().toISOString(),
        ...(choice ? { ownerId: choice.ownerId, chatId: choice.chatId } :
          { pendingId: prior?.pendingId && prior.phoneHash === phoneHash ? prior.pendingId : opaqueId() }) };
      const registration = id === 'linq' ? undefined : entry.registration ?? opaqueId();
      const checked = { linq, ...(registration && { registration }) };
      return { ...(entry.updates === false ? withdrawn : choice ? selected : blocked(firstText)), checked, participant: choice?.phone ?? phone };
    } catch (error) {
      if (error === cancel) throw error;
      const message = error.status === 401 ? 'Linq rejected this token.' : error.status === 403 ? 'Linq denied permission to read ' + step + '.'
        : error.status === 429 ? 'Linq is limiting requests. Wait before retrying.'
        : 'Linq could not verify ' + step + '. Check your connection, token and SDK header settings.';
      if (!inputs) return blocked(message);
      const action = await chooseExplicit(message, [['retry', 'Retry'], ['replace', 'Use a different token'], later]);
      if (action === 'later') return blocked('Set up later');
      if (action === 'replace') {
        key = undefined;
        line = process.env[names.line] || prior?.line;
        phone = process.env[names.phone] || undefined;
        browse = false;
      }
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  if (!process.stdin.isTTY || !process.stderr.isTTY || process.argv.includes('--json')) {
    console.error('Use your own terminal after selecting a Linq connection.');
    process.exitCode = 1;
  } else if ((read(runtimePath)?.state ?? 'stopped') !== 'stopped') {
    console.error('Stop Jobber before setting up Linq.');
    process.exitCode = 1;
  } else {
    const id = process.argv[2] ?? 'linq';
    const config = readSettingsFile();
    config.connections = selectedConnections(config);
    const result = await prepareLinqSetup(id, { interactive: true, config });
    if (result.checked) updateSettings(current => {
      if (!isDeepStrictEqual({ ...current, connections: selectedConnections(current) }, config))
        throw new Error('Settings changed during Linq setup. Review again.');
      return connectionChanges(current, { checked: new Map([[id, result.checked]]) });
    });
    console.error(result.next);
  }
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

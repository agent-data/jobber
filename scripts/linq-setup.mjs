import { hash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { LinqAPIV3 } from '@linqapp/sdk';
import { updateSettings } from '../models/settings.mjs';
import { home, configPath } from './settings.mjs';
import { verifyLinqHistory } from './linq-enrollment.mjs';

const path = join(home, 'linq-enrollment.json');
const runtimePath = join(home, 'runtime.json');
const read = file => existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
const blocked = (next, missing = []) => ({ ready: false, missing, next });
const fingerprint = value => hash('sha256', value);
const verified = { ready: true, missing: [], next: 'Start Jobber to connect the verified direct conversation.' };
const privateStep = 'Run node scripts/linq-setup.mjs in your own terminal to see the enrollment text and line. Then repeat setup.';

function save(state) {
  const temporary = path + '.' + process.pid;
  writeFileSync(temporary, JSON.stringify(state) + '\n', { mode: 0o600, flag: 'wx', flush: true });
  renameSync(temporary, path);
}

function instructions({ line, text }) {
  if (!process.stdout.isTTY || process.argv.includes('--json')) return privateStep;
  return 'For a shared line, check your contact registration first. See docs/linq.md. ' +
    'Send “' + text + '” from your selected phone to ' + line + ' as a direct iMessage. Then repeat setup.';
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  const pending = read(path);
  if (!process.stdout.isTTY || !pending?.text) {
    console.error('Use your own terminal after setup requests a verification text.');
    process.exitCode = 1;
  } else console.log(instructions(pending));
}

// Never route saved credentials through inherited SDK debug or API overrides.
function linqClient() {
  return new LinqAPIV3({ apiKey: process.env.LINQ_API_KEY, baseURL: 'https://api.linqapp.com/api/partner',
    logLevel: 'off', webhookSecret: null, fetchOptions: { redirect: 'error' } });
}

function matches(state) {
  const { LINQ_API_KEY: key, JOBBER_LINQ_OWNER_PHONE: phone, JOBBER_LINQ_LINE: line } = process.env;
  return state && key && state.keyHash === fingerprint(key) && (!line || line === state.line)
    && (!phone || state.phoneHash === fingerprint(phone));
}

export function inspectLinqSetup() {
  if (process.env.LINQ_WEBHOOK_SECRET?.trim()) return blocked(
    'You have a manual listener secret. Keep that listener or stop it and verify subscription removal. Then remove LINQ_WEBHOOK_SECRET before guided enrollment.');
  const missing = ['LINQ_API_KEY', 'JOBBER_LINQ_OWNER_PHONE'].filter(key => !process.env[key]?.trim());
  if (missing.length) return blocked('Enter the missing Linq settings in your own terminal.', missing);
  const invalid = ['JOBBER_LINQ_OWNER_PHONE', 'JOBBER_LINQ_LINE']
    .filter(key => process.env[key] && !/^\+[1-9][0-9]{1,14}$/.test(process.env[key]));
  if (invalid.length) return blocked('Enter each number with a plus sign, country code and digits only.', invalid);
  const state = read(path);
  if (matches(state)) {
    const saved = read(configPath)?.linq;
    if (state.proof && saved?.ownerId === state.proof.ownerId && saved?.line === state.line) return verified;
    if (state.text) return blocked(instructions(state));
  }
  return blocked('Continue setup to verify the direct iMessage conversation.');
}

export async function prepareLinqSetup() {
  const inspection = inspectLinqSetup();
  if (inspection.ready || inspection.missing.length || process.env.LINQ_WEBHOOK_SECRET?.trim()) return inspection;
  if ((read(runtimePath)?.state ?? 'stopped') !== 'stopped') return blocked('Run npm run stop before phone enrollment.');
  const phone = process.env.JOBBER_LINQ_OWNER_PHONE;
  const client = linqClient();
  let state = read(path);
  let step = 'assigned lines';
  try {
    if (!matches(state)) {
      const { phone_numbers: lines } = await client.phoneNumbers.list();
      if (!lines.length) return blocked('No lines found. Check your Linq account and API key.');
      const line = process.env.JOBBER_LINQ_LINE || read(configPath)?.linq?.line || (lines.length === 1 && lines[0].phone_number);
      const selected = lines.find(row => row.phone_number === line);
      if (!selected || selected.line_type === 'RCS' || line === phone)
        return blocked('Choose an assigned iMessage line different from your own phone. Use npm run setup -- --credential JOBBER_LINQ_LINE.', ['JOBBER_LINQ_LINE']);
      state = { keyHash: fingerprint(process.env.LINQ_API_KEY), phoneHash: fingerprint(phone), line,
        startedAt: new Date().toISOString(), text: 'Jobber ' + randomBytes(6).toString('hex') };
      save(state);
      return blocked(instructions(state));
    }
    if (!state.proof) {
      step = 'direct conversation';
      const chats = client.chats.listChats({ from: state.line, to: phone });
      const proof = await verifyLinqHistory(chats, async chatId => {
        step = 'message history';
        return (await client.chats.messages.list(chatId, { limit: 10 })).messages;
      }, { ...state, phone });
      if (!proof) return blocked('No matching direct iMessage found. ' + instructions(state));
      state = { keyHash: state.keyHash, phoneHash: state.phoneHash, line: proof.line, proof };
      save(state);
    }
  } catch (error) {
    if (!(error instanceof LinqAPIV3.APIError)) throw error;
    return blocked('Linq could not verify ' + step + (error.status ? ' (HTTP ' + error.status + ')' : '') +
      '. Check your connection and API key. Repeat setup.');
  }
  updateSettings(saved => ({ ...saved, linq: { ownerId: state.proof.ownerId, line: state.proof.line } }));
  return verified;
}

// A built owner alone never authorizes an external registration. Existing, manually
// supplied credentials keep their separate lifecycle until the user chooses setup.
export function managedEnrollment(enrollment) {
  if (!enrollment) return null;
  const state = read(path);
  if (!state && process.env.LINQ_WEBHOOK_SECRET?.trim()) return null;
  const saved = read(configPath)?.linq;
  if (!state?.proof || !matches(state) || process.env.LINQ_WEBHOOK_SECRET?.trim() ||
      saved?.ownerId !== enrollment.ownerId || saved?.line !== enrollment.line ||
      state.proof.ownerId !== enrollment.ownerId || state.proof.line !== enrollment.line)
    throw new Error('The built iMessage enrollment does not match private setup. Check your Linq credentials and repeat npm run setup.');
  return state.proof;
}

export async function linqReadiness() {
  if (!read(configPath)?.linq) return blocked('Run npm run setup and choose iMessage.');
  const { status } = await import('./runtime.mjs');
  const current = await status();
  if (current.state !== 'ready' || !current.listener?.ready || !current.listener.destinationRef)
    return blocked('Check npm run status for the iMessage listener and Jobber services. Run npm run stop before restarting.');
  return { ready: true, missing: [], next: 'Send a new direct iMessage from your enrolled phone. Check for a reply.' };
}

export function subscriptionClient() {
  const key = process.env.LINQ_API_KEY;
  if (!key || read(path)?.keyHash !== fingerprint(key))
    throw new Error('Restore the original LINQ_API_KEY before verifying removal. Then run npm run stop.');
  return linqClient().webhookSubscriptions;
}

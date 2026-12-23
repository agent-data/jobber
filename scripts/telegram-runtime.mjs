import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Pool } from 'pg';
import { checkReceiver, TelegramIssue } from '../notifications/telegram-api.mjs';
import { telegramRuntimeKeys } from '../notifications/destination.mjs';
import { telegramBindings } from '../notifications/telegram-bindings.mjs';
import { schedulerDatabaseUri } from '../scheduling/runtime.mjs';
import { telegramInputs } from './telegram-account.mjs';
import { channelRegistration } from './channel-registrations.mjs';
import { databaseOperation } from './postgres.mjs';
import { platformEnvironment } from './service-environment.mjs';
import { ownedProcess } from './process-identity.mjs';

// Verify the actual account at every start. A bad optional credential cannot
// inherit another bot's registration, authority, webhook or polling secret.
export async function telegramRuntime(receipt, eveEnv) {
  const senders = {};
  const accounts = receipt.notifications.connections.filter(item => item.telegram?.botId);
  const pending = new Map();
  const secrets = Map.groupBy(accounts, item => telegramInputs(item).secret);
  receipt.telegram = await Promise.all(accounts.map(async account => {
    const { id, registration, telegram } = account;
    const { route } = channelRegistration(account);
    const state = { id, registration, mode: telegram.mode, route };
    const keys = telegramRuntimeKeys(registration);
    eveEnv[keys.token] = eveEnv[keys.secret] = '';
    const inputs = telegramInputs(account);
    try {
      if (inputs.secret && secrets.get(inputs.secret).length > 1)
        throw new TelegramIssue('Use a different private webhook secret for each Telegram account.');
      await checkReceiver(inputs, telegram);
      const secret = inputs.mode === 'poll' ? randomBytes(32).toString('base64url') : inputs.secret;
      senders[keys.token] = eveEnv[keys.token] = inputs.token;
      eveEnv[keys.secret] = secret;
      if (inputs.mode === 'poll') pending.set(id, { account, token: inputs.token, secret });
      return state;
    } catch (error) {
      return { ...state, issue: error instanceof TelegramIssue ? error.message : 'Check Telegram settings and restart Jobber.' };
    }
  }));
  const unavailable = new Set(receipt.telegram.filter(item => item.issue).map(item => item.id));
  receipt.notifications.connections = receipt.notifications.connections.map(item =>
    unavailable.has(item.id) ? { id: item.id, channel: item.channel, telegram: { mode: item.telegram.mode } } : item);
  return {
    senders,
    async start(launch, save) {
      for (const item of receipt.telegram) {
        if (!pending.has(item.id)) continue;
        const { account, token, secret } = pending.get(item.id);
        const config = { account, owner: join(receipt.home, 'runtime.json'), eve: { url: receipt.eve.url, process: receipt.eve.process },
          receipt: join(receipt.home, 'telegram-' + item.registration + '-' + randomBytes(6).toString('hex') + '.json') };
        try {
          Object.assign(item, await launch(process.execPath, [join(receipt.appRoot, 'scripts', 'telegram-poller.mjs')],
            { ...platformEnvironment(), JOBBER_POLL_TOKEN: token, JOBBER_POLL_SECRET: secret, JOBBER_POLL_CONFIG: JSON.stringify(config) },
            receipt.appRoot, join(receipt.home, 'logs', 'telegram-' + item.registration + '.log')), { receipt: config.receipt });
        } catch {
          item.issue = 'Telegram poller did not start. Check the private receiver log and restart Jobber.';
        }
        save(receipt);
      }
    },
  };
}

export async function telegramStatus(receipt, notifications, healthy) {
  if (!receipt.telegram?.length) return;
  const receivers = receipt.telegram;
  for (const item of receivers) {
    item.ready = false;
    if (item.issue || !healthy) continue;
    if (item.mode === 'webhook') { item.ready = true; continue; }
    try {
      const lifecycle = existsSync(item.receipt) ? JSON.parse(readFileSync(item.receipt, 'utf8')) : undefined;
      if (lifecycle?.pid === item.process.pid) item.lifecycle = lifecycle;
      if (!ownedProcess(item.process, item.receipt)) item.issue = lifecycle?.issue ?? 'Telegram poller exited. Inspect its private log and restart.';
      else if (lifecycle?.issue) item.issue = lifecycle.issue;
      else if (lifecycle?.state === 'polling') item.ready = true;
      else item.starting = true;
    } catch { item.issue = 'Check the Telegram process receipt and private log.'; }
  }
  if (!healthy) return;
  try {
    const { uri } = databaseOperation(receipt.postgres.configuration, 'connection');
    const pool = new Pool({ connectionString: schedulerDatabaseUri(uri), application_name: 'jobber-telegram-status', max: 1, connectionTimeoutMillis: 2500 });
    try {
      const paired = await telegramBindings(pool).list(notifications.connections);
      const ids = new Set(paired.map(row => row.destination.connectionId));
      for (const item of receivers) item.paired = ids.has(item.id);
    } finally { await pool.end(); }
  } catch {
    for (const item of receivers) item.pairingIssue = 'Private pairing status unavailable. Check local storage.';
  }
}

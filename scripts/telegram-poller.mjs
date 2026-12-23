import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { telegramRequest, TelegramIssue } from '../notifications/telegram-api.mjs';
import { channelRegistration } from './channel-registrations.mjs';
import { ownedProcess } from './process-identity.mjs';

const shutdown = new AbortController();
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => shutdown.abort());
const { signal } = shutdown;
const { JOBBER_POLL_TOKEN: token, JOBBER_POLL_SECRET: secret, JOBBER_POLL_CONFIG: config } = process.env;

async function poll({ account, eve, receipt, owner }) {
  const endpoint = new URL(channelRegistration(account).route, eve.url);
  if (endpoint.origin !== 'http://127.0.0.1:' + endpoint.port || account.telegram.mode !== 'poll')
    throw new Error('Invalid receiver configuration.');
  const botId = account.telegram.botId;
  let offset, advanced, lastHandled, prior, failures = 0;
  function record(state, issue) {
    const value = { pid: process.pid, at: new Date().toISOString(), state, issue, lastHandled };
    const temp = receipt + '.tmp';
    writeFileSync(temp, JSON.stringify(value), {mode: 0o600});
    renameSync(temp, receipt);
    if (prior !== state + issue) console.log(JSON.stringify(value));
    prior = state + issue;
  }
  // Detached launch can outlive an interrupted parent. Do not contact
  // Telegram until the supervisor has persisted ownership of this child.
  const deadline = Date.now() + 10000;
  for (;;) {
    const runtime = JSON.parse(readFileSync(owner, 'utf8'));
    if (runtime.state !== 'stopped' && runtime.telegram?.some(item => item.registration === account.registration &&
        item.process?.pid === process.pid && item.receipt === receipt)) break;
    if (Date.now() >= deadline || signal.aborted) throw new Error('Unrecorded Telegram poller.');
    await delay(100);
  }
  record('starting');
  while (!signal.aborted) {
    try {
      if (!ownedProcess(eve.process, receipt))
        throw Object.assign(new TelegramIssue('The verified Eve process stopped. Restart Jobber.'), { stop: true });
      // Only the next call confirms lower IDs. Forget stale offsets after
      // sleep and ambiguous requests. No final confirmation on shutdown.
      // https://core.telegram.org/bots/api#getupdates
      const elapsed = Date.now() - advanced;
      const next = elapsed >= 0 && elapsed < 86400000 ? offset : undefined;
      offset = undefined;
      const batch = await telegramRequest(token, 'getUpdates', {
        offset: next, timeout: 30, limit: 8, allowed_updates: ['message', 'callback_query'],
      }, AbortSignal.any([signal, AbortSignal.timeout(45000)]));
      if (!Array.isArray(batch)) throw new TelegramIssue('Invalid Telegram poll result. No further offset confirmed.');
      for (const update of batch) {
        signal.throwIfAborted();
        const id = update?.update_id;
        if (!Number.isSafeInteger(id) || id < 0 || !ownedProcess(eve.process, receipt))
          throw new TelegramIssue('Cannot verify the update or Eve owner. Confirmation withheld.');
        const response = await fetch(endpoint, {
          method: 'POST', redirect: 'error', body: JSON.stringify(update),
          headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': secret },
          signal: AbortSignal.any([signal, AbortSignal.timeout(45000)]),
        });
        const result = await response.json();
        if (result?.reason === 'sign_in_uncertain')
          throw new TelegramIssue('Telegram sign-in submission is uncertain. Check the original request before restarting.');
        if (!response.ok || result?.botId !== botId || result.updateId !== id || result.handled !== true ||
            !result.reason || (result.reason === 'admitted' && !result.deliveryId))
          throw new TelegramIssue('Eve handoff unconfirmed. Check the Telegram outcome in the Eve log.');
        offset = id + 1;
        advanced = Date.now();
        lastHandled = { updateId: id, reason: result.reason, at: new Date(advanced).toISOString() };
      }
      failures = 0;
      record('polling');
    } catch (error) {
      if (signal.aborted) break;
      const issue = error instanceof TelegramIssue ? error.message : 'Local handoff failed. Check Eve and the receiver log.';
      if (error.stop || [401, 409].includes(error.status)) {
        record('failed', issue);
        process.exitCode = 1;
        return;
      }
      record('retrying', issue);
      const wait = Math.max(Math.min(60, 2 ** Math.min(6, failures++)), error.retryAfter ?? 0);
      try { await delay(wait * 1000, undefined, { signal }); }
      catch (interrupted) { if (!signal.aborted) throw interrupted; }
    }
  }
  record('closed');
}

try {
  if (!token || !secret || !config) throw new Error('Missing receiver inputs.');
  await poll(JSON.parse(config));
} catch {
  console.error('Start the Telegram receiver through Jobber. Check the private receiver configuration and restart.');
  process.exitCode = 1;
}

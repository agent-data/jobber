import { command } from './setup-commands.mjs';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { confirm, isCancel } from '@clack/prompts';
import { approve, cancel, prose, say } from './setup-prompts.mjs';
import { Pool } from 'pg';
import { TelegramIssue } from '../notifications/telegram-api.mjs';
import { telegramBindings } from '../notifications/telegram-bindings.mjs';
import { schedulerDatabaseUri } from '../scheduling/runtime.mjs';
import { databaseOperation } from './postgres.mjs';
import { home } from './settings.mjs';
import { status } from './runtime.mjs';

// The wizard revisits an unfinished bot. Explicit --pair also allows the
// owner to authorize an additional private chat. See docs/telegram.md.
export async function pairTelegram(id, expectedRegistration) {
  const runtime = await status();
  const receiver = runtime.telegram?.find(item => item.id === id);
  if (runtime.state === 'ready' && !receiver && runtime.connections.some(item => item.id === id && item.channel === 'telegram'))
    throw new Error('No Telegram receiver for this bot. Stop Jobber when ready and choose Repair a saved connection in setup.');
  if (runtime.state !== 'ready' || !receiver?.ready)
    throw new TelegramIssue(`Start Jobber with the selected Telegram receiver and check ${command('status')} before pairing.`);
  if (receiver.pairingIssue) throw new TelegramIssue(receiver.pairingIssue);
  if (expectedRegistration && expectedRegistration !== receiver.registration)
    throw new TelegramIssue('The selected bot changed. Check this receiver again.');
  if (expectedRegistration && receiver.paired) return;
  const receipt = JSON.parse(readFileSync(join(home, 'runtime.json'), 'utf8'));
  const account = receipt.notifications.connections.find(item => item.id === id && item.registration === receiver.registration);
  if (!account?.telegram?.botId) throw new TelegramIssue('The selected bot changed. Review setup before pairing.');
  const { uri } = databaseOperation(receipt.postgres.configuration, 'connection');
  const pool = new Pool({ connectionString: schedulerDatabaseUri(uri), application_name: 'jobber-telegram-pair', max: 1 });
  const pairs = telegramBindings(pool);
  function accepted(answer) {
    if (isCancel(answer) && expectedRegistration) throw cancel;
    if (!answer || isCancel(answer)) throw new TelegramIssue('Telegram pairing cancelled. You can retry or finish later.');
  }
  let challenge;
  try {
    challenge = await pairs.issue(account);
    if (!challenge) throw new TelegramIssue('An active pairing link already exists. Continue in its original terminal or wait up to five minutes and retry.');
    const output = process.stderr;
    prose('\nOpen this private link within five minutes and press Start. Keep it out of chat and logs.');
    say(challenge.link);
    for (;;) {
      say('');
      const ready = await confirm({ output, message: 'Did you press Start in your own private chat?' });
      // Keep cancellation distinct from a confirmed pairing. The finally
      // block attempts retirement and warns on failure. https://bomb.sh/docs/clack/packages/prompts/
      accepted(ready);
      const claim = await pairs.claimant(account, challenge.hash);
      if (!claim) throw new TelegramIssue('This link expired or is no longer active. Retry pairing for a new link.');
      if (claim.waiting) {
        prose('\nStart has not arrived yet. Allow time for delivery and check the same link again, or cancel.');
        continue;
      }
      const { ownerId, chatId, threadId } = claim.destination;
      const name = claim.username ? '@' + claim.username + ' ' : '';
      say('');
      const approved = await approve('Allow ' + name + 'user ' + ownerId + ' in private chat ' + chatId +
          (threadId ? ' topic ' + threadId : '') + ' to use Jobber and receive updates via @' + account.telegram.username + '?');
      accepted(approved);
      if (!await pairs.confirm(account, challenge.hash, claim.destination))
        throw new TelegramIssue('That link expired or is no longer active. Retry pairing for a new link.');
      // confirm consumes the reviewed claim in the same statement as
      // binding. https://www.postgresql.org/docs/18/queries-with.html#QUERIES-WITH-MODIFYING
      challenge = undefined;
      prose('\nPaired. When ready, check a private reply. Model use can cost money. Verify updates separately.');
      return;
    }
  } finally {
    try { if (challenge) await pairs.cancel(account, challenge.hash); }
    catch { console.error('Could not retire the pairing link. Keep it private and wait five minutes before retrying.'); }
    try { await pool.end(); }
    catch { console.error('Could not confirm the pairing database connection closed. Check status privately.'); }
  }
}

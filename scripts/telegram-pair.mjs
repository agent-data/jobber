import { command } from './setup-commands.mjs';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { confirm, isCancel } from '@clack/prompts';
import { Pool } from 'pg';
import { telegramBindings } from '../notifications/telegram-bindings.mjs';
import { schedulerDatabaseUri } from '../scheduling/runtime.mjs';
import { databaseOperation } from './postgres.mjs';
import { home } from './settings.mjs';
import { status } from './runtime.mjs';

export async function pairTelegram(id) {
  const runtime = await status();
  const receiver = runtime.telegram?.find(item => item.id === id);
  if (runtime.state !== 'ready' || !receiver?.ready)
    throw new Error(`Start Jobber with the selected Telegram receiver and check ${command('status')} before pairing.`);
  const receipt = JSON.parse(readFileSync(join(home, 'runtime.json'), 'utf8'));
  const account = receipt.notifications.connections.find(item => item.id === id && item.registration === receiver.registration);
  if (!account?.telegram?.botId) throw new Error('The selected bot changed. Review setup before pairing.');
  const { uri } = databaseOperation(receipt.postgres.configuration, 'connection');
  const pool = new Pool({ connectionString: schedulerDatabaseUri(uri), application_name: 'jobber-telegram-pair', max: 1 });
  const pairs = telegramBindings(pool);
  let challenge;
  try {
    challenge = await pairs.issue(account);
    const output = process.stderr;
    output.write('Open this private link within five minutes and press Start. Keep it out of chat and logs.\n' + challenge.link + '\n');
    for (;;) {
      const ready = await confirm({ output, message: 'Did you press Start in your own private chat?' });
      // Keep cancellation distinct from a confirmed pairing. The finally
      // block still retires this attempt. https://bomb.sh/docs/clack/packages/prompts/
      if (isCancel(ready) || !ready) throw new Error('Telegram pairing cancelled. Start pairing again in your private terminal.');
      const claim = await pairs.claimant(account, challenge.hash);
      if (!claim) {
        output.write('No current claim yet. Allow time for delivery or cancel and retry if the link expired.\n');
        continue;
      }
      const { ownerId, chatId, threadId } = claim.destination;
      const name = claim.username ? '@' + claim.username + ' ' : '';
      const approve = await confirm({ output, initialValue: false,
        message: 'Allow ' + name + 'user ' + ownerId + ' in private chat ' + chatId +
          (threadId ? ' topic ' + threadId : '') + ' to use Jobber and receive updates via @' + account.telegram.username + '?' });
      if (isCancel(approve) || !approve) throw new Error('Telegram pairing cancelled. Start pairing again in your private terminal.');
      if (!await pairs.confirm(account, challenge.hash, claim.destination))
        throw new Error('That link expired or was replaced. Start pairing again.');
      output.write('Paired. Send a private message to check for a reply.\n');
      return;
    }
  } finally {
    try { if (challenge) await pairs.cancel(account, challenge.hash); }
    finally { await pool.end(); }
  }
}

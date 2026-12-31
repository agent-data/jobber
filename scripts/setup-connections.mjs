import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { TelegramIssue } from '../notifications/telegram-api.mjs';
import { assistantNotices, callerAccess } from './connections.mjs';
import { home, launchShell, readSettingsFile } from './settings.mjs';
import { cancel, choose, chooseExplicit, connectionSummary, field, prose, say } from './setup-prompts.mjs';
import { ownerCommand } from './setup-commands.mjs';
import { assistantAccess, assistantGuide } from './setup-assistant.mjs';
import { clients } from './assistant-clients.mjs';
import { automatic, visitClient } from './client-setup.mjs';
import { visitOrder } from './setup-channels.mjs';

function repair(id) {
  prose('To change a saved receiver, open Change settings → Repair a saved connection for ' + id + '. Review any restart before proceeding.');
}

// A long poll can take 30 seconds. Only the existing poller consumes updates.
// The owner can wait at the prompt and recheck without repeated service calls.
function telegramGuide(id, live) {
  const receiver = live.telegram?.find(item => item.id === id);
  prose('\nUse only trusted groups. Pairing protects private chats. Group commands, mentions and replies can still reach Jobber.');
  if (!receiver?.paired)
    prose('When pairing is available, open the private link and press Start within five minutes. Verify the bot, account, chat and any topic here.');
  if (!receiver) {
    prose('\nUse a dedicated BotFather bot for polling or keep the registered HTTPS webhook.');
    return repair(id);
  }
  if (receiver.issue || receiver.pairingIssue) {
    say(receiver.issue ?? receiver.pairingIssue);
    return;
  }
  if (!receiver.ready) {
    prose(receiver.starting ? 'Wait for the first poll (about 30 seconds), then check live status again.'
      : 'Check the private receiver log and recheck before pairing.');
    return;
  }
  if (receiver.mode === 'webhook') {
    field('Forward only the registered webhook POST to ', live.origin + receiver.route);
    prose('Preserve the body and X-Telegram-Bot-Api-Secret-Token. Verify forwarding privately before pairing.');
  }
  if (receiver.paired) prose('Already paired. Check the reply and any updates in your intended private chat.');
  else return receiver.registration;
}

async function linqGuide({ id, updates }, live) {
  if (updates === false) {
    const issue = live.linq?.[id]?.issue;
    if (issue) say(issue);
    return prose('Updates are off for this line. Use Manage update destinations in setup to restore them.');
  }
  prose('\nLinq picks iMessage, RCS or SMS per message. SMS has no delivery receipts. A missing receipt alone is no reason to resend.');
  prose('A shared line requires an allowed contact and an inbound text first. Check your plan before relying on scheduled sends.');
  const line = live.linq?.[id];
  if (!line) {
    prose('\nChoose an assigned Linq line and direct chat privately. See docs/linq.md for shared contacts and manual webhooks.');
    return repair(id);
  }
  if (line.issue || line.deliveryIssue) say(line.issue ?? line.deliveryIssue);
  if (line.issue || line.deliveryIssue) return repair(id);
  if (live.linqStatusIssue) return say(live.linqStatusIssue);
  if (!line.manual && !line.listener?.ready) {
    prose('\nWait for this listener to connect. Check its private log if it stays unavailable.');
    return;
  }
  if (line.destinationRef || line.listener?.destinationRef) {
    prose('\nYour direct chat is already bound. Check delivery there separately.');
    return;
  }
  // Only this private prompt needs the number. Verify that the same launch
  // still owns it. Saved settings can describe another pending selection.
  const receipt = JSON.parse(readFileSync(join(home, 'runtime.json'), 'utf8'));
  if (receipt.state !== 'ready' || receipt.startedAt !== live.startedAt) {
    prose('\nThe running service changed. Check live status again before texting.');
    return;
  }
  const active = receipt.notifications.connections.find(item => item.id === id)?.linq;
  if (!active?.pendingId) return repair(id);
  if (line.manual) {
    prose('\nCheck that your signed webhook forwards this line to Jobber. See docs/linq.md.');
    if (await choose('Have you verified forwarding for this line?', [
      ['later', 'Not yet'], ['verified', 'Yes, forwarding is ready'],
    ]) !== 'verified') return;
  }
  prose('\nOn a shared line, check your contact list first. See docs/linq.md.');
  prose('If you have not texted yet, send one direct text from the selected phone to ' + active.line + '. This can use a model and cost money.');
  prose('Check live status after receipt. If you texted while stopped or several chats match, repair this line and choose your direct chat.');
}

// The owner already selected accounts in setup. Walk that selection in
// order. On a later live check, let the owner choose an account to revisit.
// See docs/channels.md and https://eve.dev/docs/channels/telegram/reference
export function finished(item, live) {
  if (item.channel === 'telegram') {
    const bot = live.telegram?.find(receiver => receiver.id === item.id);
    return bot?.ready && bot.paired && !bot.issue && !bot.pairingIssue;
  }
  const line = live.linq?.[item.id];
  if (!line || line.issue || live.linqStatusIssue || !(line.manual || line.listener?.ready)) return false;
  if (item.updates === false) return true;
  return !line.deliveryIssue &&
    (line.destinationRef || line.listener?.destinationRef);
}

export function phoneHeading(id) {
  const [type, account] = id.split(':');
  return 'Finish ' + (type === 'linq' ? 'Linq' : 'Telegram') + ' setup' + (account ? ' · ' + account : '');
}

export async function guideConnections(result, check, remaining, { inputs, approvals, invited, configurePhone }) {
  const access = assistantAccess();
  let id, lastConnection;
  function deferPhone(item, deferred) {
    inputs.deferPhone(item.id, deferred);
    item.deferred = deferred;
  }
  // Show shared access once at registration, including after delayed startup.
  let needsAccessNotice = true;
  for (;;) {
    const accounts = result.connections.filter(item => item.channel !== 'terminal');
    if (!accounts.length) return result;
    if (remaining) {
      const next = visitOrder(accounts).find(item => remaining.has(item.id));
      if (!next) break;
      id = next.id;
    } else {
      id ??= await chooseExplicit('Finish a connection', [
        ...accounts.map(item => [item.id, (item.app ? clients[item.app] + ' · ' + item.id : item.id) +
          (item.deferred && !finished(item, result.live) ? ' · Set up later' : '') +
          ' · ' + item.conversation + ' · ' + item.delivery]),
        ['later', 'Finish later and continue'],
      ]);
      if (id === 'later') break;
    }
    const item = accounts.find(account => account.id === id);
    if (!item) {
      prose('This connection is no longer selected.');
      id = undefined;
      continue;
    }
    lastConnection = id;
    const assistant = item.channel === 'mcp' || item.channel === 'a2a';
    if (!remaining || !assistant) prose(connectionSummary(item));
    const saved = assistant && readSettingsFile().connections?.find(entry => entry.id === id)?.assistant;
    if (item.app !== saved?.app) throw new Error('The selected app changed. Reopen setup to review it.');
    if (automatic(item.app)) {
      const approval = approvals?.get(id);
      const approved = !saved.deferred && saved.profile && saved.skill !== undefined &&
        isDeepStrictEqual(approval, saved);
      if (await visitClient({ shell: launchShell, saved, approved,
        remember: (previous, choice) => inputs.assistant(id, previous, choice),
        access: (choice, signal) => access(item, result.live, choice, { signal }),
      })) invited.add(clients[item.app]);
      if (!remaining) break;
      remaining.delete(id);
      id = undefined;
      continue;
    }
    if (assistant && needsAccessNotice) {
      prose(callerAccess);
      for (const notice of assistantNotices) prose(notice);
      needsAccessNotice = false;
    }
    const complete = !assistant && finished(item, result.live);
    if (complete && item.deferred) deferPhone(item, false);
    if (remaining && complete) {
      prose(item.channel === 'telegram' ? '✓ Telegram is paired.' :
        item.updates === false ? 'Linq updates are off.' : '✓ Linq direct chat saved. Check delivery separately.');
      remaining.delete(id);
      continue;
    }
    const pending = !assistant && item.conversation === 'setup needed';
    let registration;
    if (!pending || !remaining) {
      if (item.channel === 'telegram') registration = telegramGuide(id, result.live);
      else if (item.channel === 'linq') await linqGuide(item, result.live);
      else {
        await assistantGuide(item, result.destinations.filter(receiver => receiver.connectionId === id), result.live, saved, access);
        if (saved) inputs.assistant(id, saved, { ...saved, deferred: true });
        remaining?.delete(id);
        id = undefined;
        continue;
      }
      const actions = [['check', 'Check live status again']];
      if (registration) actions.unshift(['pair', 'Pair a private chat with this bot']);
      if (!remaining) actions.push(['back', 'Back to connections']);
      if (!complete) actions.push(['defer', 'Finish this connection later']);
      if (pending) actions.push(['setup', 'Set up this account']);
      const action = await chooseExplicit(phoneHeading(id), actions);
      if (action === 'pair') {
        const { pairTelegram } = await import('./telegram-pair.mjs');
        try { await pairTelegram(id, registration); }
        catch (error) {
          if (error === cancel) throw error;
          say(error instanceof TelegramIssue ? error.message : 'Pairing could not be confirmed. Check storage and live status before retrying.');
        }
      }
      if (action === 'defer') deferPhone(item, true);
      if (action === 'defer' || action === 'back') {
        remaining?.delete(id);
        id = undefined;
        continue;
      }
      if (action !== 'setup') {
        result = check();
        if (result.status !== 'ready') return result;
        continue;
      }
    }
    const updated = await configurePhone(id);
    if (!updated) {
      deferPhone(item, true);
      remaining?.delete(id);
      id = undefined;
      continue;
    }
    if (updated.status !== 'ready') return updated;
    if (updated.live.startedAt !== result.live.startedAt) {
      if (!updated.heartbeatVerified) field('Check the heartbeat schedule with ', ownerCommand(home, 'status'));
      for (const earlier of result.connections.filter(row => finished(row, result.live))) {
        const current = updated.connections.find(row => row.id === earlier.id);
        if (!current || !finished(current, updated.live))
          prose(earlier.id + ' needs a live check after restart. Verify the receiver in status before relying on it.');
        else prose(connectionSummary(current));
      }
    }
    result = updated;
  }
  return { ...result, lastConnection };
}

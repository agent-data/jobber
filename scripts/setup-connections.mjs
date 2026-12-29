import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TelegramIssue } from '../notifications/telegram-api.mjs';
import { assistantNotices, callerAccess } from './connections.mjs';
import { home } from './settings.mjs';
import { choose, connectionSummary, say } from './setup-prompts.mjs';
import { ownerCommand } from './setup-commands.mjs';

// Multiple named clients can use one endpoint. Discovery and private
// registration belong to each client. See docs/mcp.md and patches/MCP.md.
function callerGuide({ id, channel, url }, receivers) {
  if (!url) {
    say('No current local address. Check Jobber status before supplying credentials.');
    return;
  }
  say('Register ' + id + ' in your trusted client on this computer. Recheck the address after every restart.');
  if (channel === 'a2a') {
    say('Read the public Agent Card without credentials at ' + url);
    say('Before sending credentials, verify JSONRPC 1.0 at exactly ' + new URL(url).origin + '/eve/v1/a2a');
    say('Use A2A-Version 1.0 for requests. A2A push is unavailable.');
  } else say('Use Streamable HTTP at ' + url);
  say('Use HTTP Basic with username jobber-local. Enter the password from this private file only in the client.');
  say(join(home, 'connection.json'));
  if (channel === 'mcp') say('List the five tools in your client · agent_start, agent_send, agent_get, agent_update and agent_cancel.');
  say('Discovery alone cannot confirm a reply. A registered client can start work. Confirm a reply separately when ready.');
  for (const receiver of receivers)
    say([receiver.kind, receiver.purpose, receiver.delivery, receiver.next].filter(Boolean).join(' · '));
  say('See docs/mcp.md for client registration and how to connect an update receiver.');
}

function repair(id) {
  say('When ready to interrupt service, stop Jobber. Reopen setup, open Change settings, choose Repair a saved connection for ' + id + ', then rebuild and start.');
}

// A long poll can take 30 seconds. Only the existing poller consumes updates.
// The owner can wait at the prompt and recheck without repeated service calls.
function telegramGuide(id, live) {
  const receiver = live.telegram?.find(item => item.id === id);
  say('Use only trusted groups. Pairing protects private chats. Group commands, mentions and replies can still reach Jobber.');
  if (!receiver?.paired)
    say('When pairing is available, open the private link and press Start within five minutes. Verify the bot, account, chat and any topic here.');
  if (!receiver) {
    say('Use a dedicated BotFather bot for polling or keep the registered HTTPS webhook.');
    return repair(id);
  }
  if (receiver.issue || receiver.pairingIssue) {
    say(receiver.issue ?? receiver.pairingIssue);
    return;
  }
  if (!receiver.ready) {
    say(receiver.starting ? 'Wait for the first poll (about 30 seconds), then check live status again.'
      : 'Check the private receiver log and recheck before pairing.');
    return;
  }
  if (receiver.mode === 'webhook') {
    say('Forward only the registered webhook POST to ' + live.origin + receiver.route);
    say('Preserve the body and X-Telegram-Bot-Api-Secret-Token. Verify forwarding privately before pairing.');
  }
  if (receiver.paired) say('Already paired. Check the reply and any updates in your intended private chat.');
  else return receiver.registration;
}

async function linqGuide(id, live) {
  say('Linq picks iMessage, RCS or SMS per message. SMS has no delivery receipts. A missing receipt alone is no reason to resend.');
  say('A shared line requires an allowed contact and an inbound text first. Check your plan before relying on scheduled sends.');
  const line = live.linq?.[id];
  if (!line) {
    say('Choose an assigned Linq line and direct chat privately. See docs/linq.md for shared contacts and manual webhooks.');
    return repair(id);
  }
  if (line.issue || line.deliveryIssue) say(line.issue ?? line.deliveryIssue);
  if (line.destinationRef || line.listener?.destinationRef) {
    say('Your direct chat is already bound. Check delivery there separately.');
    return;
  }
  if (line.issue || line.deliveryIssue) return repair(id);
  if (live.linqStatusIssue) return say(live.linqStatusIssue);
  if (!line.manual && !line.listener?.ready) {
    say('Wait for this listener to connect. Check its private log if it stays unavailable.');
    return;
  }
  // Only this private prompt needs the number. Verify that the same launch
  // still owns it. Saved settings can describe another pending selection.
  const receipt = JSON.parse(readFileSync(join(home, 'runtime.json'), 'utf8'));
  if (receipt.state !== 'ready' || receipt.startedAt !== live.startedAt) {
    say('The running service changed. Check live status again before texting.');
    return;
  }
  const active = receipt.notifications.connections.find(item => item.id === id)?.linq;
  if (!active?.pendingId) return repair(id);
  if (line.manual) {
    say('Check that your signed webhook forwards this line to Jobber. See docs/linq.md.');
    if (await choose('Have you verified forwarding for this line?', [
      ['later', 'Not yet'], ['verified', 'Yes, forwarding is ready'],
    ]) !== 'verified') return;
  }
  say('On a shared line, check your contact list first. See docs/linq.md.');
  say('If you have not texted yet, send one direct text from the selected phone to ' + active.line + '. This can use a model and cost money.');
  say('Check live status after receipt. If you texted while stopped or several chats match, repair this line and choose your direct chat.');
}

// The owner already selected accounts in setup. Walk that selection in
// order. On a later live check, let the owner choose an account to revisit.
// See docs/channels.md and https://eve.dev/docs/channels/telegram/reference
export function finished(item, live) {
  if (item.channel === 'telegram') {
    const bot = live.telegram?.find(receiver => receiver.id === item.id);
    return bot?.paired && !bot.issue && !bot.pairingIssue;
  }
  const line = live.linq?.[item.id];
  return line && !line.issue && !line.deliveryIssue && !live.linqStatusIssue &&
    (line.destinationRef || line.listener?.destinationRef);
}

export async function guideConnections(result, check, remaining) {
  let id;
  // New setups already reviewed shared access and the live summary. A later
  // visit goes straight to status, so show the warnings on first use there.
  let needsAccessNotice = !remaining;
  for (;;) {
    const accounts = result.connections.filter(item => item.channel !== 'terminal');
    if (!accounts.length) return result;
    if (remaining) {
      const next = accounts.find(item => remaining.has(item.id) && !finished(item, result.live));
      if (!next) break;
      id = next.id;
    } else {
      id ??= await choose('Finish a connection', [
        ...accounts.map(item => [item.id, item.id + ' · ' + item.conversation + ' · ' + item.delivery]),
        ['later', 'Finish later and continue'],
      ]);
      if (id === 'later') break;
    }
    const item = accounts.find(account => account.id === id);
    if (!item) {
      say('This connection is no longer selected.');
      id = undefined;
      continue;
    }
    const assistant = item.channel === 'mcp' || item.channel === 'a2a';
    if (!remaining || !assistant) say(connectionSummary(item));
    if (assistant && needsAccessNotice) {
      say(callerAccess);
      for (const notice of assistantNotices) say(notice);
      needsAccessNotice = false;
    }
    let registration;
    if (item.channel === 'telegram') registration = telegramGuide(id, result.live);
    else if (item.channel === 'linq') await linqGuide(id, result.live);
    else callerGuide(item, result.destinations.filter(receiver => receiver.connectionId === id));
    const actions = [['check', 'Check live status again']];
    if (registration) actions.unshift(['pair', 'Pair a private chat with this bot']);
    if (remaining) {
      if (assistant) actions.unshift(['next', 'Continue · you can register in your client later']);
      else actions.push(['defer', 'Finish this connection later']);
    } else actions.push(['back', 'Back to connections']);
    const action = await choose('Next for ' + id, actions);
    if (action === 'next' || action === 'defer' || action === 'back') {
      remaining?.delete(id);
      id = undefined;
      continue;
    }
    if (action === 'pair') {
      const { pairTelegram } = await import('./telegram-pair.mjs');
      try { await pairTelegram(id, registration); }
      catch (error) {
        say(error instanceof TelegramIssue ? error.message : 'Pairing could not be confirmed. Check storage and live status before retrying.');
      }
    }
    result = check();
    if (result.status !== 'ready') return result;
  }
  say('Reopen setup and choose the live check to return without restarting.\n' + ownerCommand(home));
  return result;
}

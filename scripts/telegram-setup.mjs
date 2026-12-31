import { randomBytes } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { telegramInputs, telegramKeys } from './telegram-account.mjs';
import { checkReceiver, TelegramIssue, validBotToken } from '../notifications/telegram-api.mjs';
import { cancel, channelCheck, choose, chooseExplicit, prose, say, section } from './setup-prompts.mjs';

const later = ['later', 'Set up later'];
const webhook = ['webhook', 'Through an existing HTTPS webhook'];

// A replacement bot cannot inherit the previous bot's pairing. Keep this
// result in the current setup edit until the common save. See docs/telegram.md.
export async function verifyTelegram(entry, connections, mode, options) {
  const { id } = entry;
  const inputs = telegramInputs({ id, telegram: { mode } });
  const actual = await checkReceiver(inputs, undefined, options);
  for (const other of connections) {
    if (other.id === id || !other.telegram) continue;
    if (other.telegram.botId === actual.botId)
      throw new TelegramIssue('This bot already has a receiver. Choose a different BotFather bot.');
    if (inputs.secret && telegramInputs(other).secret === inputs.secret)
      throw new TelegramIssue('Use a different private webhook secret for each Telegram account.');
  }
  const registration = entry.telegram?.botId === actual.botId ? entry.registration : randomBytes(16).toString('hex');
  return { registration, telegram: { mode, ...actual } };
}

export async function setupBot(entry, connections, inputs, evidence, saved) {
  const { id } = entry;
  if (id !== 'telegram') prose('Telegram · ' + id);
  say('');
  let mode = await choose('How would you like to receive messages?', [
    ['poll', 'On this computer (recommended)'], webhook, later,
  ], entry.telegram?.mode ?? 'poll');
  if (mode === 'later') return;
  section('Connect Telegram');
  prose('Use a bot dedicated to Jobber. Sharing it can interrupt another app.');
  prose('\nOpen https://t.me/BotFather and send /newbot.');
  prose('Already have a bot? Send /token to BotFather.');
  prose('\nOnly use trusted groups. Group commands, mentions and replies can reach Jobber.');
  const [token, secret, url] = telegramKeys(id, 'webhook');
  async function credential(name, label, replace) {
    if (process.env[name]?.trim() && !replace) {
      const source = inputs.source(name);
      const action = await chooseExplicit('Use ' + label + ' from ' + (source === 'environment' ? 'this terminal' :
        source === 'file' ? 'your private file' : 'this setup') + '?', [
        ['reuse', 'Use it'], ...(source === 'environment' ? [] : [['edit', 'Replace it']]), later,
      ]);
      if (action !== 'edit') return action === 'reuse';
    }
    if (inputs.source(name) === 'environment') {
      prose('Change ' + name + ' in your shell before repairing this bot.');
      return false;
    }
    say('');
    if (!await inputs.collect(name, { message: label, replace: true })) throw cancel;
    return true;
  }
  let action = 'begin';
  for (;;) {
    if (action === 'begin' || action === 'replace') {
      prose('Jobber will check the bot and its webhook settings with Telegram.');
      if (!await credential(token, 'Telegram bot token', action === 'replace')) return;
    }
    if (mode === 'webhook' && action !== 'retry' && validBotToken(process.env[token]?.trim())) {
      prose('\nUse the exact registered URL and private secret. Telegram cannot confirm the secret.');
      if (!await credential(url, 'Existing HTTPS webhook URL', action === 'correct') ||
          !await credential(secret, 'Webhook secret', action === 'correct')) return;
    }
    try {
      // Pairing belongs to the saved bot. An unsaved replacement can be
      // changed back before the owner commits this setup.
      const result = await channelCheck('Checking Telegram', signal =>
        verifyTelegram(saved ?? entry, connections, mode, { signal, evidence }));
      if (mode === 'poll') inputs.discard([secret, url]);
      return result;
    } catch (error) {
      if (!(error instanceof TelegramIssue)) throw error;
      prose(error.message);
      const conflict = mode === 'poll' && evidence.hook?.url;
      const rejected = error.status === 401 || error.status === 404 || !validBotToken(evidence.token);
      const seconds = error.retryAfter;
      action = await chooseExplicit('Telegram', [
        ...(conflict ? [webhook] : []),
        ...(!rejected && !evidence.hook ? [['retry', seconds ? 'Retry after ' + seconds + ' seconds' : 'Retry']] : []),
        ...(mode === 'webhook' && evidence.hook ? [['correct', 'Correct the webhook details']] : []),
        ...(inputs.source(token) === 'environment' ? [] : [['replace', 'Enter a different bot token']]), later,
      ]);
      if (action === 'later') return;
      if (action === 'webhook') mode = 'webhook';
      if (action === 'retry' && seconds > 0)
        await channelCheck('Waiting for Telegram', signal => wait(seconds * 1000, undefined, { signal }));
    }
  }
}

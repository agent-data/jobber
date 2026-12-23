import { randomBytes } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { updateSettings } from '../models/settings.mjs';
import { telegramInputs, telegramReview } from './telegram-account.mjs';
import { checkReceiver, TelegramIssue } from '../notifications/telegram-api.mjs';
import { settings } from './settings.mjs';

export async function prepareTelegram(options, completed) {
  const selected = new Set([options.channel, options.repair, options['telegram-poll'], options['telegram-webhook']].flat());
  const issues = new Map();
  for (const entry of settings().values.connections) {
    if (!entry.telegram || !selected.has(entry.id) || telegramReview(entry).credentials.some(key => !process.env[key]?.trim())) continue;
    try {
      const actual = await checkReceiver(telegramInputs(entry));
      let verified;
      updateSettings(saved => {
        const item = saved.connections.find(connection => connection.id === entry.id);
        if (!isDeepStrictEqual(item, entry)) throw new Error('Telegram settings changed. Review setup again.');
        if (saved.connections.some(other => other !== item && other.telegram?.botId === actual.botId))
          throw new TelegramIssue('This bot already has a receiver. Choose a different BotFather bot.');
        if (item.telegram.botId !== actual.botId) item.registration = randomBytes(16).toString('hex');
        Object.assign(item.telegram, actual);
        verified = item;
        return saved;
      });
      if (!isDeepStrictEqual(settings().values.connections.find(item => item.id === entry.id), verified))
        throw new Error('Telegram settings changed. Review setup again.');
      completed.push(entry.id + ' identity and receiver check');
    } catch (error) {
      if (!(error instanceof TelegramIssue)) throw error;
      issues.set(entry.id, error.message);
    }
  }
  return issues;
}

// Bot API uses a token in the URL. Never forward native fetch errors, URLs,
// provider text or request bodies into setup, service logs or worker errors.
// https://core.telegram.org/bots/api#making-requests
export class TelegramIssue extends Error {}

export const validBotToken = token => /^\d+:[A-Za-z0-9_-]+$/.test(token);

export async function telegramRequest(token, method, body, signal) {
  if (!validBotToken(token))
    throw new TelegramIssue('Check the BotFather token and repair this Telegram connection.');
  let response, data;
  try {
    response = await fetch('https://api.telegram.org/bot' + token + '/' + method, {
      method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body), signal,
    });
    data = await response.json();
  } catch {
    throw Object.assign(new TelegramIssue('Telegram ' + method + ' returned no verified result. Check connectivity.'), { status: response?.status });
  }
  if (!response.ok || data?.ok !== true || data.result == null) {
    const status = Number.isInteger(data?.error_code) ? data.error_code : response.status;
    throw Object.assign(new TelegramIssue(status === 409 ? 'Receiver conflict. Check for another Telegram poller or webhook before restarting.'
      : status === 401 ? 'Telegram rejected the token. Repair this connection with the correct BotFather token.'
      : 'Telegram ' + method + ' failed (' + status + '). Check this bot before retrying.'), {
      status, rejected: data?.ok === false, retryAfter: Number.isInteger(data?.parameters?.retry_after) ? data.parameters.retry_after : undefined,
    });
  }
  return data.result;
}

export async function identifyBot(token, signal) {
  const bot = await telegramRequest(token, 'getMe', {}, signal);
  if (!(Number.isSafeInteger(bot.id) && bot.id > 0) || bot.is_bot !== true || typeof bot.username !== 'string' || !/^[A-Za-z0-9_]+$/.test(bot.username ?? ''))
    throw new TelegramIssue('Telegram did not identify this bot. Check its BotFather account.');
  return { botId: String(bot.id), username: bot.username };
}

// An empty webhook URL proves nothing about another poller. No getUpdates
// probes, automatic webhook registration or removal. See docs/telegram.md.
export async function checkReceiver({ token, secret, url, mode }, expected, { signal, evidence = {} } = {}) {
  const timeout = AbortSignal.timeout(12000);
  signal = signal ? AbortSignal.any([timeout, signal]) : timeout;
  // The wizard can correct private webhook details without a second lookup.
  // Runtime callers always start with fresh evidence.
  if (evidence.token !== token) Object.assign(evidence, { token, actual: undefined, hook: undefined });
  const actual = evidence.actual ??= await identifyBot(token, signal);
  if (expected && (actual.botId !== expected.botId || actual.username !== expected.username))
    throw new TelegramIssue('This Telegram bot or username changed. Repair setup and rebuild before using it.');
  const hook = evidence.hook ?? await telegramRequest(token, 'getWebhookInfo', {}, signal);
  if (typeof hook.url !== 'string' || (hook.allowed_updates != null && !Array.isArray(hook.allowed_updates)))
    throw new TelegramIssue('Telegram did not confirm the webhook settings.');
  evidence.hook = hook;
  if (mode === 'poll') {
    if (hook.url !== '') throw new TelegramIssue('Webhook conflict. Keep the current webhook or choose a dedicated polling bot.');
  } else {
    if (!/^[a-zA-Z0-9_-]{1,256}$/.test(secret ?? '') || !URL.canParse(url) || new URL(url).protocol !== 'https:' || hook.url !== url)
      throw new TelegramIssue('Check the existing HTTPS webhook URL and secret. Jobber left the webhook unchanged.');
    if (hook.allowed_updates?.length && !['message', 'callback_query'].every(type => hook.allowed_updates.includes(type)))
      throw new TelegramIssue('The webhook must accept message and callback_query. Check the existing Telegram subscription.');
  }
  return actual;
}

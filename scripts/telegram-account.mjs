import { command } from './setup-commands.mjs';
// Keep private inputs out of both the reviewed snapshot and generated channel.
// Node's environment names exclude "-". Escape "_" too, so work-bot and
// work_bot never share credentials. https://nodejs.org/api/environment_variables.html
export function telegramKeys(id, mode) {
  const name = id.split(':')[1]?.toUpperCase().replaceAll('_', '_U').replaceAll('-', '_H');
  const prefix = 'JOBBER_TELEGRAM_' + (name ? name + '_' : '');
  return [prefix + 'BOT_TOKEN', ...(mode === 'webhook' ? [prefix + 'WEBHOOK_SECRET', prefix + 'WEBHOOK_URL'] : [])];
}

export function selectTelegramModes(connections, edits) {
  const changed = new Set();
  for (const mode of ['poll', 'webhook']) {
    for (const id of edits['telegram-' + mode] ?? []) {
      const item = connections.find(entry => entry.id === id && entry.channel === 'telegram');
      if (!item || changed.has(id)) throw new Error('Choose exactly one receiving mode per selected Telegram connection.');
      changed.add(id);
      item.telegram = { ...item.telegram, mode };
    }
  }
}

export function telegramReview({ id, telegram }, runtime, retained = true) {
  const mode = telegram?.mode;
  const credentials = telegramKeys(id, mode);
  const receiver = runtime?.telegram?.find(item => item.id === id);
  if (receiver) {
    const conversation = receiver.issue ? 'unavailable' : receiver.starting ? 'starting' :
      receiver.ready ? mode === 'poll' ? 'polling' : 'webhook configured, inbound unverified' : 'unavailable';
    const next = receiver.issue ?? receiver.pairingIssue ?? (!receiver.ready ? `Check ${command('status')} and the private receiver log.` :
      receiver.paired ? 'Send a private message to check for a reply.' :
      `In your private terminal run\n${command('setup', '--pair')} ` + id);
    return { id, channel: 'telegram', mode, credentials, conversation, delivery: receiver.pairingIssue ? 'unknown' :
      receiver.paired ? 'paired, delivery unverified' : 'not established', next };
  }
  const missing = credentials.filter(key => !process.env[key]?.trim());
  const flags = (retained ? '--repair ' : '--channel ') + id + (mode ? ' --telegram-' + mode + ' ' + id : '');
  const repeat = 'Keep ' + flags + ' in your review and approved --apply.';
  const next = !mode ? 'Select --telegram-poll ' + id + ' for a dedicated bot or --telegram-webhook ' + id + ' for an existing HTTPS webhook. ' + repeat
    : missing.length ? 'Enter ' + missing.join(', ') + ' privately. ' + repeat
    : !telegram.botId ? 'Verify this bot during setup. ' + repeat : 'Start Jobber and check the receiver in status.';
  return { id, channel: 'telegram', mode, credentials, conversation: telegram?.botId ? 'configured, unverified' : 'setup needed',
    delivery: 'not established', next };
}

export function telegramInputs({ id, telegram: { mode } }) {
  const [token, secret, url] = telegramKeys(id, mode).map(key => process.env[key]?.trim());
  return { mode, token, secret, url };
}

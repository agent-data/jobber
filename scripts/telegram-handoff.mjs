import { Client } from 'undici';

// The caller verifies the loopback origin and Eve process. A per-request
// dispatcher keeps both message and secret on this hop. See docs/telegram.md.
export async function forwardTelegram(endpoint, update, secret, signal) {
  const dispatcher = new Client(endpoint.origin);
  try {
    const response = await fetch(endpoint, {
      dispatcher, method: 'POST', redirect: 'error', body: JSON.stringify(update),
      headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': secret },
      signal: AbortSignal.any([signal, AbortSignal.timeout(45000)]),
    });
    return { ok: response.ok, result: await response.json() };
  } finally {
    await dispatcher.close();
  }
}

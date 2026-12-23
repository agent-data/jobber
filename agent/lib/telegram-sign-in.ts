import { AsyncLocalStorage } from 'node:async_hooks';

// Native eve_auth: checks both requesters and catches its own errors. It
// delivers no session input. Observe only this callback's API operations.
// https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/packages/eve/src/channels/telegram/authorization-callback.ts#L15-L69
type Evidence = { id: string; sender: string; attempted: number; sent: number; completed: boolean; declined: boolean };
export const signIn = new AsyncLocalStorage<Evidence>();

export const telegramFetch: typeof fetch = async (input, init) => {
  const proof = signIn.getStore();
  const method = typeof input === 'string' ? input.split('/').at(-1) : undefined;
  let prompt = false;
  if (proof && typeof init?.body === 'string') {
    const body = JSON.parse(init.body);
    const ephemeral = body.ephemeral_message_parameters;
    prompt = method === 'sendMessage' && ephemeral?.callback_query_id === proof.id &&
      String(ephemeral.receiver_user_id) === proof.sender;
    if (prompt) proof.attempted++;
    if (method === 'answerCallbackQuery' && body.callback_query_id === proof.id) {
      if (body.show_alert === true && !proof.attempted) proof.declined = true;
      else if (proof.sent && proof.attempted === proof.sent) proof.completed = true;
    }
  }
  // A failing callback answer does not undo a successful prompt. Clone
  // only the small sign-in response, never file downloads or ordinary replies.
  const response = await fetch(input, { ...init, redirect: 'error',
    ...(proof && !init?.signal ? { signal: AbortSignal.timeout(15000) } : {}),
  }).catch(() => { throw new Error('Telegram transport failed. Check the receiver and provider connection.'); });
  if (prompt && proof && response.ok) {
    const receipt = await response.clone().json();
    if (receipt?.ok === true && receipt.result) proof.sent++;
  }
  return response;
};

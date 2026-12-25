import { timingSafeEqual } from 'node:crypto';
import { telegramChannel, type TelegramChannel, type TelegramChannelEvents, type TelegramChannelState } from 'eve/channels/telegram';
import type { HttpRouteDefinition, RouteHandlerArgs } from 'eve/channels';
import { z } from 'zod';
import { channelRegistration } from '../../scripts/channel-registrations.mjs';
import { runtimeNotifications, telegramRuntimeKeys } from '../../notifications/destination.mjs';
import { notificationFollowUpContext } from '../../notifications/follow-up.mjs';
import { telegramAccess } from '../../scheduling/runtime.mjs';
import { config, requiredEnvironment } from './config';
import { trackAdmission } from './telegram-admission';
import { signIn, telegramFetch } from './telegram-sign-in';

type Bot = { id: string; registration: string; telegram: { botId: string; username: string; mode: 'poll' | 'webhook' } };
type Args = RouteHandlerArgs<TelegramChannelState>;
type Handler = HttpRouteDefinition<TelegramChannelState>['handler'];

// Read only what the access gate and receipt need. Delegate the original
// verified request unchanged to Eve's parser, triggers and file policy.
const user = z.object({ id: z.int(), is_bot: z.boolean(), username: z.string().optional() });
const message = z.object({
  message_id: z.int(), chat: z.object({ id: z.int(), type: z.enum(['private', 'group', 'supergroup', 'channel']) }),
  from: user.optional(), text: z.string().optional(), caption: z.string().optional(),
  message_thread_id: z.int().optional(), is_topic_message: z.boolean().optional(),
  photo: z.array(z.object({ file_id: z.string() })).optional(), document: z.object({ file_id: z.string() }).optional(),
  reply_to_message: z.object({ message_id: z.int().optional(), from: user.optional() }).optional(),
  external_reply: z.object({}).optional(), quote: z.object({}).optional(), reply_to_story: z.object({}).optional(),
});
const updateSchema = z.object({
  update_id: z.int().nonnegative(), message: message.optional(),
  callback_query: z.object({ id: z.string().min(1), from: user, data: z.string().optional(), message: message.optional() }).optional(),
});
type Update = z.infer<typeof updateSchema>;

// Only explain a native no-op after dispatch. No matching admission for an
// addressed message is a failure. Recheck on upgrades, including Telegram's
// substring mention and reply-to-any-bot behavior in Eve 1.27.
// https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/channels/telegram/defaults.ts#L169-L204
function nativeSkip(update: Update, username: string) {
  const item = update.message;
  if (!item) return update.callback_query?.data?.startsWith('eve:') ? 'unconfirmed' : 'unsupported_action';
  if (item.from?.is_bot) return 'bot_sender';
  if (item.chat.type === 'channel') return 'channel_post';
  const text = item.text || item.caption || '';
  if (!text.trim() && !item.document && !item.photo?.some(file => file.file_id)) return 'no_native_content';
  if (item.chat.type === 'private' || item.reply_to_message?.from?.is_bot) return 'unconfirmed';
  const command = /^\/[A-Za-z0-9_]+(?:@([A-Za-z0-9_]+))?(?:\s|$)/u.exec(text);
  return (command && (!command[1] || command[1].toLowerCase() === username.toLowerCase())) ||
    text.toLowerCase().includes('@' + username.toLowerCase()) ? 'unconfirmed' : 'unaddressed_group';
}

async function dispatch(bot: Bot, update: Update, request: Request, args: Args, native: Handler) {
  const before = new Date().toISOString();
  const callback = update.callback_query;
  const item = update.message ?? callback?.message;
  if (!item) return { reason: callback ? 'no_callback_chat' : 'unsupported_update' };
  const sender = callback?.from ?? item.from;
  const chat = String(item.chat.id);
  const privateChat = item.chat.type === 'private';
  const topic = (privateChat || item.is_topic_message) && item.message_thread_id !== undefined
    ? String(item.message_thread_id) : undefined;
  const context: string[] = [];
  // A start payload is never human input, including stale, forwarded and
  // group uses. Only a private, direct start message may claim a link.
  const text = item.text || item.caption || '';
  if (!callback && /jobber_[A-Za-z0-9_-]{32}/.test(text)) {
    const code = /^\/start(?:@([a-zA-Z0-9_]+))?\s+(jobber_[a-zA-Z0-9_-]{32})\s*$/.exec(item.text ?? '');
    if (!code || !privateChat || !sender || sender.is_bot ||
        (code[1] && code[1].toLowerCase() !== bot.telegram.username.toLowerCase())) return { reason: 'invalid_pairing' };
    const username = /^[a-zA-Z0-9_]+$/.test(sender.username ?? '') ? sender.username : undefined;
    const claimed = await (await telegramAccess()).claim(bot, code[2], String(sender.id), chat, topic, username);
    return { reason: claimed ? 'pairing_claimed' : 'pairing_unavailable' };
  }
  if (privateChat) {
    if (!sender || sender.is_bot) return { reason: 'private_sender_missing' };
    const access = await (await telegramAccess()).access(bot, String(sender.id), chat, topic);
    if (!access.allowed) return { reason: 'private_not_paired' };
    // A quote can identify an older part. Never substitute a different
    // notification for an external or unidentified reply. See docs/telegram.md.
    const replyId = item.reply_to_message?.message_id;
    const quoted = item.reply_to_message || item.quote;
    if (access.ref && !callback && !item.external_reply && !item.reply_to_story && (!quoted || (replyId && replyId > 0))) {
      try { context.push(...await notificationFollowUpContext({
        destinationRef: access.ref, before, authority: runtimeNotifications(), telegramMessageId: replyId,
      })); }
      catch { console.warn(JSON.stringify({ event: 'telegram.context.unavailable', connection: bot.id, updateId: update.update_id })); }
    }
  }
  const attributes = { jobberConnectionId: bot.id, jobberRegistration: bot.registration, jobberBotId: bot.telegram.botId,
    ...(topic && {jobberThreadId: topic}) };
  const observed = trackAdmission(args, 'telegram:' + bot.telegram.botId + ':' + update.update_id, attributes, context);
  const proof = callback?.data?.startsWith('eve_auth:') ? {
    id: callback.id, sender: String(callback.from.id), attempted: 0, sent: 0, completed: false, declined: false,
  } : undefined;
  const call = () => native(request, observed.args);
  const response = await (proof ? signIn.run(proof, call) : call());
  const receipt = await observed.settled();
  if (!response.ok) return { reason: 'unconfirmed' };
  if (receipt) return receipt;
  if (proof) return { reason: proof.completed ? 'sign_in_posted' : proof.declined ? 'sign_in_declined' :
    proof.attempted ? 'sign_in_uncertain' : 'unconfirmed' };
  return { reason: nativeSkip(update, bot.telegram.username) };
}

// Eve replaces a handler for the whole event. Keep its nonempty text reply
// path, including rejection, separate from optional progress. See ../../docs/phone-presentation.md.
export const telegramText: NonNullable<TelegramChannelEvents['content.completed']> = async ({ data }, ctx) => {
  const { kind, phase, value } = data;
  if (kind !== 'text' || typeof value !== 'string' || !value) return;
  if (phase === 'reply') {
    await ctx.channel.telegram.post(value);
    return;
  }
  if (phase !== 'narration' || data.interrupted || !data.runId || !value.trim() ||
      ctx.session.schedule || ctx.session.parent) return;

  // Start on the active chat/topic now. Completion can follow a later reply.
  // Eve's errors may contain the response body, so keep just scalar diagnostics.
  const identity = { sessionId: ctx.session.id, partId: data.partId };
  const startedAt = Date.now();
  ctx.waitUntil(ctx.channel.telegram.post(value).then(
    sent => console.info(JSON.stringify({ event: 'telegram.progress.posted', timestamp: new Date().toISOString(),
      ...identity, messageId: sent.id || undefined, durationMs: Date.now() - startedAt })),
    error => console.warn(JSON.stringify({ event: 'telegram.progress.failed', timestamp: new Date().toISOString(),
      ...identity, durationMs: Date.now() - startedAt, errorName: error instanceof Error ? error.name : typeof error })),
  ));
};

export function jobberTelegram(registration: string): TelegramChannel {
  const { route } = channelRegistration({ channel: 'telegram', registration });
  const entries = config.connections as unknown as Bot[] | undefined;
  const account = entries?.find(item => item.registration === registration && item.telegram);
  const keys = telegramRuntimeKeys(registration);
  const channel = telegramChannel({
    route, botUsername: account?.telegram.username,
    credentials: {
      botToken: () => requiredEnvironment(keys.token),
      webhookSecretToken: () => requiredEnvironment(keys.secret),
    },
    api: { fetch: telegramFetch },
    events: { 'content.completed': telegramText },
  });
  // One in-flight dispatch per registration, in local arrival order. Telegram
  // retains custody until the reply. No new store of inbound messages.
  let previous = Promise.resolve();
  // Telegram can retry a webhook while a sign-in response is ambiguous.
  // Suppress another attempt for the update retention period in this process.
  const uncertain = new Map<number, number>();
  return {
    ...channel,
    routes: channel.routes.map(native => native.transport === 'websocket' ? native : {
      ...native,
      async handler(request, args) {
        const given = Buffer.from(request.headers.get('X-Telegram-Bot-Api-Secret-Token') ?? '');
        const secret = Buffer.from(process.env[keys.secret] ?? '');
        if (!account || !process.env[keys.token] || !secret.length || given.length !== secret.length || !timingSafeEqual(given, secret))
          return new Response('unauthorized', { status: 401 });
        const ready = previous.then(async () => {
          const parsed = updateSchema.safeParse(await request.clone().json().catch(() => null));
          if (!parsed.success || (parsed.data.message && parsed.data.callback_query)) return new Response('invalid', { status: 400 });
          const updateId = parsed.data.update_id;
          for (const [id, expiry] of uncertain) if (expiry < Date.now()) uncertain.delete(id);
          const outcome = uncertain.has(updateId) ? { reason: 'sign_in_uncertain' } :
            await dispatch(account, parsed.data, request, args, native.handler).catch(() => ({ reason: 'unconfirmed' }));
          if (outcome.reason === 'sign_in_uncertain') uncertain.set(updateId, Date.now() + 86400000);
          const handled = !['unconfirmed', 'sign_in_uncertain'].includes(outcome.reason);
          const evidence = { handled, updateId, ...outcome };
          console.info(JSON.stringify({ event: 'telegram.update', at: new Date().toISOString(), connection: account.id, ...evidence }));
          return Response.json({ botId: account.telegram.botId, ...evidence }, { status: handled ? 200 : 503 });
        });
        previous = ready.then(() => {}, () => {});
        return ready;
      },
    }),
  };
}

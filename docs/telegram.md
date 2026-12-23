# Connect Telegram

Use a dedicated [BotFather bot](https://core.telegram.org/bots/features#botfather) to talk to Jobber and receive updates. Keep its token and the pairing link in your own private terminal. Anyone Jobber answers can ask it to use files and run commands under your account. **Only add this bot to groups you trust.** Pairing protects private chats. Groups keep [Eve's native triggers](https://eve.dev/docs/channels/telegram/reference#dispatch), including commands, mentions and replies. [Telegram privacy mode](https://core.telegram.org/bots/features#privacy-mode) affects which messages arrive.

[Phone replies](phone-presentation.md) can include a brief plan and progress during a longer search. Progress is sent in the background and can arrive after the answer.

## Set up a local bot

1. In `npm run setup`, select **Telegram**, then **Poll locally with a dedicated bot**. Check that no other service uses the bot. [Webhook inspection](https://core.telegram.org/bots/api#getwebhookinfo) cannot detect another poller and starting a second can interrupt the first.
2. Enter the bot token privately. Review the connection, apply setup, then build and start. Preparation and startup check [getMe](https://core.telegram.org/bots/api#getme) and the webhook registration. A registered webhook blocks polling. Jobber leaves it in place.
3. Check `npm run status`. Allow the first long poll to finish, usually within 30 seconds. When the connection reports `polling`, run `npm run setup -- --pair telegram` in your private terminal. For a named account, use its full connection ID instead.
4. Open the [private link](https://core.telegram.org/bots/features#deep-linking) and press **Start** within five minutes. Confirm only your own account, chat and any displayed topic back in the terminal. Cancel if you cannot recognize them. Another pairing attempt invalidates the previous link. Your confirmed chat is also an update destination.
5. Check status for `paired, delivery unverified`. Send a private message when ready to use the model. Check its reply, then separately check an intended update in that same chat. Model and memory providers may charge for usage.

Use **Add a named account or assistant** for another bot. To repair one, stop Jobber, revisit its saved selection, update private credentials, then rebuild and restart. A new token for the same bot preserves its registration. Replacing the bot or removing and adding the connection requires pairing again. To withdraw that connection, stop Jobber, deselect it, rebuild and restart. Saved updates and historical references remain in storage. Removing a connection does not erase its private credentials or cancel work already admitted.

## Keep an existing webhook

Select **Keep my own HTTPS webhook** and enter the existing HTTPS URL and its distinct, high-entropy [secret token](https://core.telegram.org/bots/api#setwebhook) privately. Check that the subscription accepts `message` and `callback_query`. After startup, use the connection's `route` in the `telegram` section of `npm run status` to forward **only that POST route** from the registered URL to Eve's loopback listener. Preserve the request body and `X-Telegram-Bot-Api-Secret-Token`. Keep the remaining service private. Avoid logging headers and bodies.

The webhook registration omits the secret. Status reports the configuration separately from successful receipt. Follow the same pairing steps once the webhook is configured. Check the private Eve log for `telegram.update` and the named connection. Webhooks run serially in arrival order. Telegram can deliver concurrently and retry a failed request a finite number of times. A single webhook connection can reduce overlap. Jobber never sets, removes or redirects the webhook.

## Assistant-assisted setup

Use the [ordinary review and apply procedure](../skills/jobber-setup/references/local-setup.md#create-personal-configuration). Add one mode per selected bot to both commands. For example, review a dedicated local bot with additional options `--channel telegram --telegram-poll telegram`. For a second, externally hosted receiver use `--channel telegram:work --telegram-webhook telegram:work`. Leave the mode unset to finish later. Setup reports the exact private credential names. For each, run `npm run setup -- --credential NAME` with the reported name in your own terminal. Use `--replace` for an existing value. Run setup again with `--repair ID` for an unfinished connection. Only you should run `--pair ID`. Pairing material stays out of JSON review and assistant history.

## Check interrupted work

- For a conflict, inspect the existing receiver before restarting. A polling conflict or rejected token stops that poller. Other receivers and the scheduler can continue. Check `npm run status` for the failing connection and its private log.
- [Telegram retains pending updates for up to 24 hours](https://core.telegram.org/bots/api#getting-updates). A stalled update can block later messages. After a long outage, check what was missed. A sign-in prompt has a [short delivery window](https://core.telegram.org/bots/features#ephemeral-messages-and-commands). If its outcome is uncertain, check the original request before restarting. A provider retry can repeat that side effect.
- A saved update may have reached Telegram even if confirmation was lost. Inspect the original and its `telegram_part` events before deciding what to do. Jobber does not automatically resubmit an ambiguous or partially accepted update. A provider message ID alone cannot establish device display.

## How Jobber handles delivery

[Native Eve 1.11](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/packages/eve/src/channels/telegram/telegramChannel.ts#L255-L295) accepts webhooks and starts background dispatch. Build creates a separate ignored [channel declaration](https://eve.dev/docs/channels/custom#file-location-and-identity) per verified account. Names and paths contain a random registration. A build preserves edited declarations and stops for review. Keep custom extensions outside the managed `telegram-jobber-*` and `linq-jobber-*` names.

Local polling uses a private secret to forward up to eight updates, one at a time, to the same [wrapped native route](https://eve.dev/docs/channels/custom#wrap-an-existing-channels-routes) as webhook mode. An idle bot makes roughly 2,880 long polls a day without invoking the model or heartbeat. [getUpdates](https://core.telegram.org/bots/api#getupdates) confirms prior items on the next request with a higher offset. Restart begins at the earliest unconfirmed item. Jobber advances only after a matching [Eve admission](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/packages/eve/src/client/delivery-events.ts#L13-L34), committed pairing claim, native sign-in result or explained skip. A success status alone cannot prove admission. Eve deduplicates [recent keys](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/packages/eve/src/channel/delivery-idempotency.ts#L1-L14) per session. Replacing a session or exceeding that window can allow a replay.

Private messages and buttons require the current bot, sender and chat. Local confirmation grants access and records the exact destination in the [existing notification database](../notifications/DESTINATIONS.md). The [durable worker](https://eve.dev/docs/patterns/durable-cross-channel-notifications#handle-ambiguous-delivery) checks the binding and token identity again, sends the finished text using [sendMessage](https://core.telegram.org/bots/api#sendmessage) in parts up to 4,096 UTF-16 units and saves receipts individually. This starts no model turn.

Local checks cover setup, route rejection, Eve admission and replay, and worker startup. Live pairing, provider callbacks, receipt semantics, attachment handling and actual arrival still need verification with real bots.

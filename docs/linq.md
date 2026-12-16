# Connect iMessage through Linq

Choose **iMessage** in `npm run setup` to use the same direct conversation for replies and proactive updates. You need an existing Linq account, a Linq API key, an iMessage-capable Linq line and your own iMessage phone number. Terminal use alone requires none of these.

Jobber runs a Linq listener on your computer while the service runs. Linq receives your phone number and messages. Messaging, model and memory providers may charge for usage. Setup reads Linq history to verify the conversation. It sends no test message.

## Prepare the line

Use a line you control. Setup reuses a saved selection or the only [assigned line](https://docs.linqapp.com/channel/imessage/api/resources/phone_numbers/methods/list/). If several lines are available, choose one in your Linq account. In your own terminal, run `npm run setup -- --credential JOBBER_LINQ_LINE` to save it. Include the plus sign and country code. Use `--replace` to change a saved value.

For a [shared line](https://github.com/linq-team/linq-cli/tree/v2.8.0#quick-start), register your phone as a contact first. Jobber does not purchase lines, sign in to a Linq profile or add contacts.

1. Use the Linq CLI profile for the same account in your own terminal. Check any profile or token overrides. Run `node_modules/.bin/linq phonenumbers` from the checkout to confirm the line.
2. Run `node_modules/.bin/linq contacts list`. If your phone is absent and you want to register it, run `node_modules/.bin/linq contacts add PHONE`. Replace `PHONE` with your international number. This command exposes that number to local command history and process inspection.
3. Check the contact list again. The [contact commands](https://github.com/linq-team/linq-cli/blob/v2.8.0/src/commands/contacts/add.ts) require an authenticated shared-line profile with organization details. Contact registration alone gives no access to Jobber.

## Enroll the intended phone

1. Stop any running instance with `npm run stop`. If you already run a separate listener, see [Manual listeners](#manual-listeners).
2. Run `npm run setup`. Choose iMessage and enter the Linq API key and your own phone number privately. Review the services, history access and registration before continuing.
3. Send the displayed text from your selected phone to the selected Linq line in a direct iMessage. Leave Jobber stopped. If a coding agent runs setup, use `node scripts/linq-setup.mjs` in your own terminal for the text and line.
4. Repeat setup to check the message. Confirm startup after verification. Jobber starts the listener and enables the conversation for updates. No separate notification setting is required.
5. Check `npm run status`. Look for `state` equal to `ready` and `listener.ready` equal to `true`. Send a new message to confirm a visible reply.

If verification fails, check the phone, line, contact registration and exact message. Setup needs one identifiable direct chat, both active participants and the new text via iMessage. It checks one page of up to ten messages. [Message retention](https://docs.linqapp.com/channel/imessage/guides/webhooks/#recovering-missed-webhooks) and page order can limit what is available. Repeat setup after Linq receives the message. No background process polls your inbox.

## Start, stop and restart

`npm run start` starts Jobber and its listener. A second start reuses the running instance. `npm run stop` stops forwarding, checks removal of the owned subscription and stops the other services. The next start obtains a fresh signing secret and reuses the verified conversation. Closing a terminal chat leaves Jobber running.

Keep the computer and services running to receive texts. Messages during downtime or startup can be missed. A working listener or webhook acknowledgment does not prove a visible reply. The [notification sender](../notifications/LINQ.md) separately tracks outbound attempts and receipts.

| Observation | Action |
| --- | --- |
| The setup reports a missing credential | Use `npm run setup -- --credential LINQ_API_KEY` or `npm run setup -- --credential JOBBER_LINQ_OWNER_PHONE` in your own terminal. |
| The listener stops or reports `target_update_failed` | Check the network, `listener.lastEvent` in `npm run status` and the private `logs/linq.log` under `JOBBER_HOME`. Run `npm run stop` before restarting. |
| Stop cannot verify removal | Restore the original Linq key and connectivity. Repeat `npm run stop`. Keep the private receipts. |
| A registration is uncertain or changed | Compare the private listener receipt with the subscription in Linq. Resolve any remaining registration with Linq before repeating stop. Never delete a subscription based on its event name alone. |
| A direct message gets no reply | Check `listener.ready`, Eve health and `linq.message.denied` events in the private Eve log. Check the sender, line and direct conversation. |

### Manual listeners

A previously configured listener with its own `LINQ_WEBHOOK_SECRET` remains under its operator's control. Jobber cannot verify or stop that listener. To use guided enrollment, first stop the old listener and verify removal of its subscription. Remove the manual secret from the shell and private environment file. Then repeat setup.

## Configuration and authorization

The pinned [Linq SDK](https://unpkg.com/@linqapp/sdk@0.47.1/src/resources/chats/chats.ts) filters [chats](https://docs.linqapp.com/channel/imessage/api/resources/chats/methods/list_chats/) by assigned line and intended phone. Setup checks all matching chat pages before reading [messages](https://docs.linqapp.com/channel/imessage/api/resources/chats/subresources/messages/methods/list/) in the unique direct chat. It checks participant roles, message ID, sender, chat, creation time, protocol and a [random verification text](https://nodejs.org/api/crypto.html#cryptorandombytessize-callback).

Private `JOBBER_HOME/linq-enrollment.json` retains the pending verification or [compact proof](../notifications/DESTINATIONS.md#trusted-setup), with fingerprints for matching credentials and phone. The completed proof excludes message bodies. `config.json` stores only the native sender in `linq.ownerId` and the receiving handle in `linq.line` for the build. The launcher checks the built authority, records the exact chat in notification storage and reads the destination back before starting the scheduler. A binding never grants access by itself.

[Eve 1.11.0](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/packages/eve/src/channels/linq/linqChannel.ts) verifies incoming signatures at `/eve/v1/linq`. The [adapter](https://unpkg.com/@linqapp/chat-sdk-adapter@0.5.1/dist/message-parser.js) maps the sender handle ID to the author, with a handle-string fallback. Jobber admits only a known direct conversation from the enrolled sender on the enrolled line. It rejects self, bots, groups, missing identity and the `unknown` sentinel. Accepted messages refresh the trusted chat binding. A storage failure preserves ordinary conversation and records a diagnostic. See [phone replies](phone-presentation.md).

Eve retains the native sender principal. A digest of the sender and line binds [heartbeat controls](../scheduling/DAILY-WAKE-UP.md#owner-access) to the current enrollment. [Scheduled attempts](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/packages/eve/src/schedules/subscription.ts#L404-L415) recheck the sender. A line change alone preserves the same sender's schedule authority.

To revoke access, stop Jobber, set `linq` to `null` in the private configuration, rebuild and restart. Changing a file cannot cancel already admitted work. To replace the phone or key, stop with the original key first. Replace the private input and repeat setup.

## Listener ownership

Jobber modifies [Linq CLI 2.8.0](https://github.com/linq-team/linq-cli/blob/v2.8.0/src/commands/webhooks/listen.ts) under its [Apache 2.0 license](https://github.com/linq-team/linq-cli/blob/v2.8.0/LICENSE). Standard CLI output includes the signing secret even in JSON mode. The [managed-mode patch](../patches/linq-cli/@linqapp+cli+2.8.0.patch) uses a private [Node IPC channel](https://nodejs.org/api/child_process.html#optionsstdio) instead. Installation and listener launch verify the pinned version, patch and installed file. If verification fails, run `npm run apply-patches`.

The CLI waits for Jobber to record process ownership. It requests only `message.received` on the [selected line](https://docs.linqapp.com/channel/imessage/guides/webhooks/subscriptions/#filtering-by-phone-number) with automatic creation retries disabled. It passes the fresh secret once to the launcher for Eve, keeps its own copy for native signature checks and forwards to the resolved loopback port. The listener uses an isolated profile directory and ignores normal output. The scheduler receives the API key for sending. The signing secret stays out of its environment, arguments and receipts. Codex and OpenClaw child processes receive their own channel settings without the Linq key or scheduler credentials. Same-account access to local processes remains sensitive.

Native reconnect updates the relay target without changing the signing secret. The private receipt holds current state. Jobber and the CLI [append](https://nodejs.org/api/fs.html#fsappendfilesyncpath-data-options) lifecycle changes, failures and recovery to `JOBBER_HOME/logs/linq.log`. Match entries by receipt filename and process ID. Entries include time, stage and any reported HTTP status. They omit URLs, phone numbers, credentials and message bodies. Each transition flushes one small record. If `listener.historyIncomplete` appears or Jobber reports a log error, check disk space and permissions.

On stop, Jobber checks process ownership before signaling the CLI. The [native signal handler](https://github.com/linq-team/linq-cli/blob/v2.8.0/src/commands/webhooks/listen.ts#L169-L209) calls [cleanup](https://github.com/linq-team/linq-cli/blob/v2.8.0/src/commands/webhooks/listen.ts#L445-L473), which attempts deletion by subscription ID and continues even if deletion fails.

After exit, Jobber [retrieves the exact subscription](https://docs.linqapp.com/channel/imessage/api/resources/webhook_subscriptions/methods/retrieve/). HTTP 404 indicates absence at that check. It cannot show whether the subscription changed before the CLI attempted deletion. If the subscription remains, Jobber compares the ID, creation time, relay target, line and event before a [fallback deletion](https://docs.linqapp.com/channel/imessage/api/resources/webhook_subscriptions/methods/delete/), then checks for HTTP 404. This comparison protects only the fallback. If creation lost its response, Jobber checks the recorded relay target against the [account list](https://docs.linqapp.com/channel/imessage/api/resources/webhook_subscriptions/methods/list/). It never deletes by target. Unresolved ownership blocks replacement.

## Evidence and limits

Isolated checks cover installation, missing credentials, cancellation before registration and process ownership. Recorded history demonstrates verification against an existing direct iMessage. A live managed subscription, shared-line filtering, restart, visible replies and proactive arrival still require separate qualification. Carrier fallback can change the protocol of an individual message.

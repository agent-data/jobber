# Connect iMessage, RCS or SMS through Linq

Choose **iMessage, RCS or SMS (Linq)** in the [setup wizard](channels.md#choose-connections). Each line can receive conversations and has one chosen direct chat for proactive updates. No separate notification address is needed. Linq [selects the protocol](https://docs.linqapp.com/channel/imessage/guides/messaging/protocol-selection/) per message. Features such as typing and read receipts vary by service.

**Connect only trusted senders.** Anyone who can reach Jobber on the line, including eligible group participants, can ask it to access files, run commands and use shared memory and schedules. Choosing your direct chat for updates does not limit who can talk to Jobber.

Use an existing Linq account, API key and assigned number. Linq processes phone numbers and messages. Messaging, model and memory providers can charge for usage. Setup checks lines and chat participants. It sends no test text and does not scan message history.

## Prepare the line

If you leave the token blank, setup keeps its name and skips account checks and listener downloads for that line. You can start other connections. Choosing an existing chat without entering a phone number still requires an account check.

Setup offers the Linq CLI when Jobber will run a [local listener](https://eve.dev/docs/channels/linq/reference#inbound-messages). Several lines can share that tool. Each keeps its own registration and direct chat. An [existing signed webhook](#manual-listeners) alone needs no CLI.

Use a line you control. Setup reuses the saved [assigned line](https://docs.linqapp.com/channel/imessage/api/resources/phone_numbers/methods/list/), selects the sole line or asks you to choose privately. For structured setup you can save the line first with `jobber setup --credential JOBBER_LINQ_LINE` in your own terminal. Include the plus sign and country code.

For a [shared line](https://github.com/linq-team/linq-cli/tree/v2.8.0#quick-start), check the contact list first, even if you run your own webhook. Jobber leaves account sign-in and contact changes to you.

1. Run `jobber setup --software-only` and choose **Check contacts on a shared Linq line**. Approve any required download. Wait for the instruction to check your contacts. Jobber can keep running.
2. Setup prints commands for this installation. Run them in your private terminal from any folder. They use [the same Node executable as Jobber](https://nodejs.org/api/process.html#processexecpath), including a private copy.
3. Check your profile and token overrides. If you need to sign in, use the printed `login` command and [enter the token at the prompt](https://github.com/linq-team/linq-cli/blob/829bd720e661589bfe603b24a10395eab0d521b3/src/commands/login.ts). Run the printed `phonenumbers` and `contacts list` commands to check the line and your phone. [Contact commands](https://github.com/linq-team/linq-cli/blob/v2.8.0/src/commands/contacts/add.ts) require an authenticated shared-line profile with organization details.
4. To register a missing phone, replace only `contacts list` at the end of the printed command with `contacts add PHONE`. Use the number including the plus sign and country code. The number can appear in command history and process listings. Check the list again. A registered contact must text the shared line first.

## Choose your direct chat

1. If you already operate a webhook, read [Manual listeners](#manual-listeners) first. Keep an existing forwarder or listener in place while you review your choices.
2. Choose Linq during setup. To add it later, run `jobber setup`, decline the live check if offered and choose **Review or change settings → Change connections**. Use **Add another account or assistant** for additional lines. Choose Linq and enter a short name such as `work`. Choose each line only once.
3. Enter the [Linq API token](https://dashboard.linqapp.com/api-tooling) privately. Check the assigned number first. Enter the number you text from, with the plus sign and country code. To browse [existing chats](https://docs.linqapp.com/channel/imessage/api/resources/chats/methods/list_chats/) instead, leave the number blank and choose **Choose an existing conversation**. Check the participants before selecting a direct chat. Review the account lookup and listener registration before saving.
4. If you have no chat yet, give setup your own phone number. After startup, follow the steps for your line. To return later, select the line under **Finish a connection**. Check that the listener is connected or verify your manual webhook first. Send one ordinary direct text from the selected phone to that line. This can start a model turn and incur charges. Choose **Check live status again**. If you texted while stopped or several chats match, repair the line as described below.
5. Check `jobber status`. Look for `state` of `ready`, the connection’s `conversation` of `listener connected` and `delivery` of `bound, unverified`. A manual webhook has separate status. Send a message to check for a visible reply. Ask Jobber which destinations are available for updates.

A known chat uses the saved chat ID. A supplied phone narrows the [participant lookup](https://docs.linqapp.com/channel/imessage/api/resources/chats/methods/list_chats/) to that phone and line. A saved owner ID alone cannot narrow the provider request. Even during repair, Jobber asks before listing participants across the line. Choose a direct chat explicitly after browsing, including when only one matches. In structured setup, supply your phone or use the private picker if no chat was selected.

Jobber verifies both participants. If Linq omits their roles, Jobber [checks that conversation](https://docs.linqapp.com/channel/imessage/api/resources/chats/methods/retrieve/) before deciding whether a unique match exists. A failed check leaves setup unfinished. Jobber reuses unchanged checks through review and save.

If your direct chat is already bound, skip the first text. Check your plan before relying on scheduled sends. [SMS has no delivery receipts](https://docs.linqapp.com/channel/imessage/guides/messaging/protocol-selection/#protocol-capabilities). A missing receipt alone is no reason to resend.

To finish a pending line while Jobber runs, reopen setup, approve the live check and select the line under **Finish a connection**. Choose **Set up this account**. To repair an existing selection, decline the live check if offered, then choose **Review or change settings → Repair a saved connection or edit an account**. Select the line and direct chat privately. Check the proposed [restart](storage.md#changing-a-running-installation) before approving any interruption.

To pause updates and keep replies, open **Change settings** and choose **Manage update destinations**. Select the named Linq line, including a line awaiting its first text. Review the change for all chats on that line. Clear it to undo or cancel without saving. Save and restart to activate the change. Check that **Updates** shows **off**. Jobber keeps the listener, the selected chat or pending choice, and [historical references](../notifications/DESTINATIONS.md). Removing the connection itself also stops replies.

To restore updates, clear that line in the same menu, review and restart. Pending deliveries can resume for the same chat. An uncertain send can require reconciliation. Updates retained without a destination stay unsent. Use **Repair a saved connection** to resolve an ambiguous selection. Repair alone keeps updates off.

For [structured setup and repair](../skills/jobber-setup/references/linq.md), the manual picker `node scripts/linq-setup.mjs linq:work` requires the [checkout root](https://nodejs.org/api/cli.html#program-entry-point), Node 24+ on your path, the same `JOBBER_HOME` and a saved line. Replace `linq:work` with its connection ID.

| Private input | Default line | Additional line named `work` |
| --- | --- | --- |
| Account key | `LINQ_API_KEY` | `LINQ_API_KEY_work`, otherwise the default key |
| Intended personal phone | `JOBBER_LINQ_OWNER_PHONE` | `JOBBER_LINQ_OWNER_PHONE_work` |
| Assigned line | `JOBBER_LINQ_LINE` | `JOBBER_LINQ_LINE_work` |
| Operator-managed signing secret only | `LINQ_WEBHOOK_SECRET` | `LINQ_WEBHOOK_SECRET_work` |

Only the API key can be shared by default. To use a different account, save its named key before selection. Use `jobber setup --credential LINQ_API_KEY_work` and add `--replace` to change a saved value. Setup [escapes label characters](https://nodejs.org/api/environment_variables.html#variable-names) in private input names, doubling `_` and replacing `-` with `_d`. Use the names shown by setup.

## Start, stop and restart

`jobber start` reuses the saved build and tries to start one listener per managed line. A second start reuses a running instance. `jobber stop` stops forwarding and checks removal of each owned subscription. The next start obtains fresh signing secrets and keeps existing chat selections. Closing a terminal chat leaves Jobber running.

Keep the computer and services running. Eve needs the listener’s secret before startup. Messages during this interval or downtime can be missed. [Linq’s retry guarantees](https://docs.linqapp.com/channel/imessage/guides/webhooks/#delivery-guarantees) stop at the relay. A connected listener or acknowledged webhook cannot confirm a visible reply. The [notification sender](../notifications/LINQ.md) separately tracks outbound attempts and receipts.

| Observation | Action |
| --- | --- |
| The CLI is missing or the listener failed its startup check | [Prepare software only](channels.md#prepare-optional-software) for **Receive messages with a local Linq listener**. Setup checks that the command loads, even when `software.filesVerified` is true. A connected listener can keep running. If it failed at startup, that failure stays in status after repair. Once setup confirms readiness, run `jobber stop`, `jobber start` and `jobber status`. Check outbound updates separately. |
| A private input is missing | Use the credential command above with the reported name. Repair that connection. |
| A listener stops or reports `target_update_failed` | Check the network, that connection under `linqStatus` in `jobber status` and `JOBBER_HOME/logs/linq.log` privately. Stop before restarting. |
| Stop cannot verify removal | Keep the private receipts. Restore the original key and connectivity. Repeat `jobber stop`. Jobber withholds a replacement listener on that line while cleanup remains unresolved. |
| Ownership is uncertain or changed | Compare the private receipt with the subscription in Linq. Resolve any remaining registration before repeating stop. Never delete based on an event name or relay target alone. |
| A message gets no reply | Check the connection, shared-line contacts, Eve health and `linq.message` diagnostics in the private Eve log. |
| Updates remain unbound | Check the intended phone and line. Repair the selected connection to check the direct chat again. |

To replace a line or recipient, stop with the original key, remove that connection in setup and select the replacement. Previously scheduled updates retain their original destination. Rebuild and restart to apply changes. Removing a connection cannot cancel work already admitted.

### Manual listeners

Keep your own signed HTTPS webhook by setting the line’s private signing secret before setup. Use [Linq’s documented version](https://docs.linqapp.com/channel/imessage/guides/webhooks/#webhook-versioning), one explicit phone filter and the three [events below](#listener-ownership). Preserve signed headers and raw bodies. The default Eve path is `/eve/v1/linq`. Additional lines use `/eve/v1/linq/<registration>` with the saved registration shown privately by `npm run config`. Verify forwarding to the running instance yourself.

Jobber neither registers nor removes an operator’s webhook. To switch to a managed listener, first stop your own listener and confirm subscription removal. Stop Jobber, remove that connection and remove its manual secret from the shell and private environment file. Then add it again.

## Configuration and authorization

The [SDK](https://unpkg.com/@linqapp/sdk@0.47.1/src/resources/chats/chats.ts) looks up assigned numbers once per account during setup. For an older line with no selected chat, setup and runtime reuse only a unique configured match for that line and sender. Multiple matches require the [private picker](#choose-your-direct-chat) before repair can select a recipient. Repair [retrieves a saved chat](https://docs.linqapp.com/channel/imessage/api/resources/chats/methods/retrieve/) by ID. Otherwise setup [filters chats](https://docs.linqapp.com/channel/imessage/api/resources/chats/methods/list_chats/) by line and intended phone when known. The [iterator](https://github.com/linq-team/linq-node/blob/46ce772d95dad79c5b161abba2ab67e4c6529cfc/src/core/pagination.ts#L31-L64) follows cursors until exhaustion or a second direct match. A private picker can list all matches. Each match requires a non-group chat, the exact receiving number as self and one distinct active participant. The assigned number ID and the self handle ID can differ.

Private `JOBBER_HOME/config.json` holds the chosen line, number ID, direct chat and sender or a pending selection, with key and phone fingerprints. Protect these as personal data. The build omits fingerprints. Existing `linq-enrollment.json` proof remains usable. At launch, Jobber records and resolves the [same conversation reference](../notifications/DESTINATIONS.md#trusted-setup) for future updates. Selection establishes a destination without proving control of a phone.

[Eve 1.27.0](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/channels/linq/linqChannel.ts#L188-L317) uses its native signed webhook and [sender identity](https://unpkg.com/@linqapp/chat-sdk-adapter@0.5.1/dist/message-parser.js). Each extra line has a separate [native channel identity](https://eve.dev/docs/channels/custom#file-location-and-identity) from a [random registration](https://nodejs.org/api/crypto.html#cryptorandombytessize-callback). The hook checks the receiving line, looking up chat details when the [event omits the owner handle](https://github.com/linq-team/linq-node/blob/46ce772d95dad79c5b161abba2ab67e4c6529cfc/src/resources/webhooks.ts#L44-L162). Only a managed, single-number subscription can admit an unresolved line for ordinary conversation. Conflicting lines are rejected.

Eligible senders retain their own identity and native thread, including in groups. Only the selected direct conversation receives [notification follow-up context](../notifications/LINQ.md#receiving-a-follow-up). A storage failure leaves ordinary replies available. See [shared schedules](../scheduling/DAILY-WAKE-UP.md#owner-access) and [phone replies](phone-presentation.md).

## Listener ownership

Jobber modifies [Linq CLI 2.8.0](https://github.com/linq-team/linq-cli/blob/v2.8.0/src/commands/webhooks/listen.ts) under its [Apache 2.0 license](https://github.com/linq-team/linq-cli/blob/v2.8.0/LICENSE). Standard CLI output includes the signing secret even in JSON mode. The [managed-mode patch](../patches/linq-cli/@linqapp+cli+2.8.0.patch) uses a private [Node IPC channel](https://nodejs.org/api/child_process.html#optionsstdio) instead. [Optional preparation](../patches/README.md#normal-installation) and listener launch verify the pinned version, patch and installed file before registration. If verification fails, follow the [listener repair steps](#start-stop-and-restart).

The CLI waits for Jobber to record process ownership. It requests `message.received`, `reaction.added` and `reaction.removed` on the [selected line](https://docs.linqapp.com/channel/imessage/guides/webhooks/subscriptions/#filtering-by-phone-number) with automatic creation retries disabled. It passes the fresh secret once to the launcher for Eve, keeps its own copy for native signature checks and forwards to the resolved loopback port. The listener uses an isolated profile directory and ignores normal output. The scheduler receives the API key for sending. The signing secret stays out of its environment, arguments and receipts. Codex and OpenClaw child processes receive their own channel settings without the Linq key or scheduler credentials. Same-account access to local processes remains sensitive.

[Native reconnect](https://github.com/linq-team/linq-cli/blob/829bd720e661589bfe603b24a10395eab0d521b3/src/commands/webhooks/listen.ts#L251-L334) [updates the relay target](https://docs.linqapp.com/channel/imessage/api/resources/webhook_subscriptions/methods/update/) without changing the signing secret. Tapback approval remains opt-in. The launcher [waits for all managed starts](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Promise/allSettled) concurrently with a 90-second limit each. A failed listener [leaves other connections usable](https://docs.aws.amazon.com/wellarchitected/latest/reliability-pillar/rel_mitigate_interaction_failure_graceful_degradation.html). The private receipt holds current state. Jobber and the CLI [append](https://nodejs.org/api/fs.html#fsappendfilesyncpath-data-options) lifecycle changes, failures and recovery to `JOBBER_HOME/logs/linq.log`. Match entries by receipt filename and process ID. Entries include time, stage and any reported HTTP status. They omit URLs, phone numbers, credentials and message bodies. Each transition flushes one small record. If `listener.historyIncomplete` appears or Jobber reports a log error, check disk space and permissions.

On stop, Jobber checks process ownership before signaling the CLI. The [native signal handler](https://github.com/linq-team/linq-cli/blob/829bd720e661589bfe603b24a10395eab0d521b3/src/commands/webhooks/listen.ts#L186-L206) calls [cleanup](https://github.com/linq-team/linq-cli/blob/829bd720e661589bfe603b24a10395eab0d521b3/src/commands/webhooks/listen.ts#L485-L515), which attempts deletion by subscription ID and continues even if deletion fails.

After exit, Jobber [retrieves the exact subscription](https://docs.linqapp.com/channel/imessage/api/resources/webhook_subscriptions/methods/retrieve/). A same-account [not found](https://docs.linqapp.com/channel/imessage/error/codes/2xxx/2010/) indicates absence at that check. It cannot show whether the subscription changed before the CLI attempted deletion. If the subscription remains, Jobber compares the ID, creation time, relay target, line and event set before a [fallback deletion](https://docs.linqapp.com/channel/imessage/api/resources/webhook_subscriptions/methods/delete/), then checks for HTTP 404. This comparison protects only the fallback. If creation lost its response, Jobber checks the recorded relay target against the [account list](https://docs.linqapp.com/channel/imessage/api/resources/webhook_subscriptions/methods/list/). Absence at that instant cannot rule out a late registration. Jobber never deletes by target. Unresolved ownership blocks replacement.

Before uninstall retires the key, [Jobber](../scripts/linq-runtime.mjs) distinguishes subscription-specific HTTP 404 [code 2010](https://docs.linqapp.com/channel/imessage/error/codes/2xxx/2010/) from a missing code or the [GET example](https://docs.linqapp.com/channel/imessage/api/resources/webhook_subscriptions/methods/retrieve/) with [chat code 2001](https://docs.linqapp.com/channel/imessage/error/codes/2xxx/2001/). [SDK 0.47.1](https://unpkg.com/@linqapp/sdk@0.47.1/src/core/error.ts) takes the code directly from the response body. For ambiguous results and older removal records lacking that evidence, Jobber reads the original account’s [active and inactive subscriptions](https://docs.linqapp.com/channel/imessage/api/resources/webhook_subscriptions/methods/list/) once per key. A matching ID or relay target blocks removal. This check never requests deletion. Local shutdown can succeed while disconnection remains unverified. If the account check fails, Jobber saves the unresolved listener with its original key reference and receipt. `jobber status` shows the pending cleanup. Restarting leaves that line unavailable for replacement. Restore the key and connectivity and run `jobber stop` or retry uninstall. The retry checks the account list again without deleting by URL. Live verification requires an owner-led test with the original subscription.

## Evidence and limits

Isolated checks cover installation, missing credentials, cancellation before registration and process ownership. Recorded chat data demonstrates selection of an existing direct iMessage and preservation of its earlier reference in local PostgreSQL. A live managed subscription, shared-line filtering, restart, visible replies and proactive arrival still require separate qualification. Carrier fallback can change the protocol of an individual message.

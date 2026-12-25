# Automatic personal memory

Jobber uses one [Eve 1.27.0 memory slot](../agent/memory/hindsight.ts). Keep the
[registry's explicit turn-start mapping](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/docs/memory/_parts/memory/providers.mdx#L133-L148)
because Hindsight Eve 0.3.1 also exposes a recall event outside Eve's contract.

## One assistant across conversations

Jobber uses a [fixed scope](https://eve.dev/docs/memory#scope) for one trusted
installation. [Hindsight](https://hindsight.ai/oss/sdks/integrations/eve#scope--bank)
maps it to one bank for automatic memory and [deliberate tools](deliberate-memory.md).
A preference learned in one conversation can inform another. Each conversation
keeps its own transcript and [Eve caller and approval checks](https://eve.dev/docs/concepts/security-model#a-turn-runs-as-one-principal).

Only let people and assistants you trust contact Jobber. Even in group chats,
they can ask it to use shared search records, settings and tools.
Jobber explicitly uses [HostSandbox](https://eve.dev/docs/sandbox/host), so those
tools can run programs and read or change files accessible to the local account
even outside Jobber’s workspace.

## Unavailable memory

[Throwing during recall](https://eve.dev/docs/memory/custom-provider#failure-behavior)
ends the turn before inference. Keep the [adapter's recovery and cancellation](https://hindsight.ai/oss/sdks/integrations/eve#options)
so a transient failure leaves the conversation usable. This applies
[graceful degradation](https://sre.google/sre-book/handling-overload/) without
extra retries or a deadline change. The [adapter](https://github.com/hindsightai/hindsight/blob/a6653806c800ea3000d07f8f7a381b66fa1b0ef6/hindsight-integrations/eve/src/memory-provider.ts#L65-L118)
warns and returns null on lookup failure. It respects cancellation and warns on
capture failure without changing a completed answer.

Use the adapter's nonthrowing `onError` callback for one private `hindsight.failed`
warning per failed attempt. The callback gets only the error and phase. Bind it
to each [Eve operation](https://eve.dev/docs/memory/custom-provider#operation-context)
by constructing the lightweight adapter with the same options. This creates no
extra requests or shared mutable context. Include timestamp, phase, session,
turn, and operation ID (call ID for tools). Keep the existing stderr channel
and [correlation with minimum sensitive detail](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html#event-attributes).
The [0.3.1 client](https://github.com/hindsightai/hindsight/blob/a6653806c800ea3000d07f8f7a381b66fa1b0ef6/hindsight-integrations/eve/src/client.ts)
includes the bank path and body in HTTP errors and replaces its deadline error
with plain text. Keep just the HTTP status, the recognized timeout category,
an allowed [fetch cause code](https://github.com/nodejs/undici/blob/main/docs/docs/api/Errors.md#configuring-timeouts-for-fetch)
or `unknown`. Recheck the timeout wording on upgrades. Never print the error object.

[Earlier recalls can remain visible](https://eve.dev/docs/memory/custom-provider#recall-results)
after a skipped or failed lookup. A successful empty lookup, including the
[client's missing-bank response](https://github.com/hindsightai/hindsight/blob/a6653806c800ea3000d07f8f7a381b66fa1b0ef6/hindsight-integrations/eve/src/client.ts#L176-L198),
replaces the previous keyed block with an empty one.

## Which words enter memory

The [hook](../agent/hooks/automatic-memory.ts) keeps an exchange in
[Eve session state](https://eve.dev/docs/concepts/state#reset-state-between-turns).
Each turn replaces the previous one. Exclude child sessions and
[Jobber’s scheduled runs](https://eve.dev/docs/dynamic-schedules#prepare-payloads-and-destinations),
including fixed schedules that have no instance. Check the schedule at opening
and at each operation because [later input can clear it](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/execution/session/turn-step.ts#L1013-L1026).
Creating a schedule in conversation and calling Jobber on a client’s own timer
both count as ordinary messages. Tools retain their original scope in either mode.

Use [consumed message parts](https://eve.dev/docs/concepts/sessions-runs-and-streaming#deliveries-and-responses)
and the [admitted sender and source](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/execution/session/delivery-facts.ts#L59-L116).
Match the turn and [current caller](https://eve.dev/docs/guides/auth-and-route-protection#what-reaches-ctxsessionauth),
including the [authenticator in Eve's identity](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/kernel/principal.ts#L14-L102).
Admission exposes type, ID and issuer. Use authenticated conversation messages
from any registered channel. Eve 1.27.0 [stamps routes](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/internal/authored-definition/resolve-channel.ts#L47-L66)
with `channel:<name>`. [Subscription events](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/channel/delivery-metadata.ts#L1-L4)
use different sources even when they carry caller credentials. Recheck this
convention on upgrades. Ignore literal replies, hook continuations, non-message
events and missing attribution. Eve still sees imported history, authorized
updates, instructions and quotes. [Cross-channel sends](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/channel/cross-channel-receive.ts#L80-L100)
also carry a channel name, so keep outgoing updates out of ordinary message input.

[A2A](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/channels/a2a/execution.ts#L533-L551)
can deliver multiple text parts, including data converted to JSON text.
[Upstream MCP](https://eve.dev/docs/channels/mcp) accepts one message string.
[Jobber's Eve 1.27.0 patch](../patches/MCP.md) adds
`agent_send` and selected reads. Both start and send lack a separate context
field. The [caller](../skills/jobber/references/received-updates.md) sends the
question first and points Jobber to [the saved original](../agent/tools/get_notification.ts)
when needed. Any appended reference or host-added text still enters automatic
memory as caller text. Jobber cannot determine authorship within the string.

For phone messages, accept a single text part only. Identify
[Linq](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/channels/linq/linqChannel.ts#L271-L281)
and [Telegram](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/channels/telegram/defaults.ts#L63-L91)
by their native authenticators so the rule also applies to renamed connections.
The [Linq 0.5.1 parser](https://unpkg.com/@linqapp/chat-sdk-adapter@0.5.1/dist/message-parser.js)
combines [generated descriptions with captions](https://github.com/linq-team/linq-chat-sdk/blob/main/packages/adapter-linq/src/message-parser.ts#L154-L168).
[Eve adds a part per attachment](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/channels/chat-sdk/message-content.ts#L28-L68),
sometimes another text note. Leave that whole delivery for deliberate memory.
Separate text in the same turn still counts. If [Telegram drops an attachment](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/channels/telegram/attachments.ts#L25-L58)
before delivery, its caption can arrive as a single text part and enter memory.

## Retrieval and capture

Following [Hindsight's speaker and context guidance](https://hindsight.ai/oss/blog/2026/06/23/structuring-chat-logs#drop-the-noise),
project one joined user message into the adapter's input. The
[adapter](https://github.com/hindsightai/hindsight/blob/a6653806c800ea3000d07f8f7a381b66fa1b0ef6/hindsight-integrations/eve/src/provider-core.ts#L135-L218)
otherwise searches all user-role text, falls back to a profile query on empty
input, and captures only the last nonempty user message.
[Queued deliveries](https://eve.dev/docs/channels#overlapping-messages) count
once each in consumption order within their turn. Eve can
[batch adjacent compatible messages](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/execution/session/input-queue.ts#L228-L269)
that it has already admitted. It can also [start the next turn before reading another message](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/execution/session/next-input.ts#L41-L97).
A correction that steers a running turn does not restart [turn-start recall](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/memory/definition.ts#L123-L164).
Capture rereads the turn for later corrections
and uses [the final reply selector](https://eve.dev/docs/concepts/sessions-runs-and-streaming)
to exclude progress. With no text reply the adapter keeps only the caller's words.
Missing settlement or no eligible caller text skips capture.

Keep the original cancellation signal, scope and operation ID.
[Eve can retry a handler](https://eve.dev/docs/memory/custom-provider#requirements).
The [adapter's asynchronous write](https://github.com/hindsightai/hindsight/blob/a6653806c800ea3000d07f8f7a381b66fa1b0ef6/hindsight-integrations/eve/src/memory-provider.ts#L89-L118)
reuses the [document ID](https://hindsight.ai/oss/developer/api/retain#document_id).
It gives Jobber no extraction receipt or exactly-once processing guarantee.
[An interrupted hook can miss a correction](https://eve.dev/docs/guides/hooks#persist-events-to-your-own-database).
Check contribution IDs against [the turn's deliveries](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/protocol/session-projection/public-view.ts#L274-L320)
after each eligible input and again at completed settlement. Compare membership
only. The selector does not guarantee consumption order. Skip an incomplete
exchange, even when that loses a usable earlier statement. The selector scans
retained delivery rows per check, with a temporary ID set for this turn.
[Hook views can prune older deliveries](https://eve.dev/docs/concepts/sessions-runs-and-streaming#deliveries-and-responses).
Verify interruption recovery and completed capture separately.
Recall callbacks accessed state on Eve 1.27.0. Recheck on upgrades because the state guide doesn't list them.

## Local check

From Jobber, run `PROBE_DIRECTORY=/path/to/private/existing/directory node --test tests/personal-memory/check.mjs`
on macOS with the installed dependencies. The [fixture](../tests/personal-memory/fixture.mjs)
keeps each build and its logs under that directory. It uses a separate home,
[authenticated Eve client](https://eve.dev/docs/guides/client), disabled schedules,
and [pre-inference cancellation](https://eve.dev/docs/guides/hooks#cancel-the-running-turn-from-a-hook).
It reads real adapter requests and [interrupts the connection](https://nodejs.org/api/net.html#socketdestroyerror)
without returning a response. A dropped recall produced one correlated socket
warning and Eve reached the model boundary. An earlier question stayed out of
recall and a literal reply generated no capture request. This check makes no
model calls and cannot establish successful replies, extraction or later readback.

The check waits for the [first recall request](https://nodejs.org/api/http.html#event-request)
before queuing two corrections. Following [Eve’s queue test](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/hosts/local/cancellation-evals.integration.test.ts#L540-L607),
it matches each receipt to its consumed message, then checks the actual query
and logged turn ID. The default server processed two separate corrections.
Withholding the second hook suppressed only the second correction’s query.
A second isolated server [disables speculative execution](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/CHANGELOG.md#L431-L433)
to exercise a shared turn. The check requires evidence of that grouping,
one ordered query with both texts and no partial query when a hook is missing.
Jobber keeps Eve’s default execution settings.

With the same `PROBE_DIRECTORY`, run `node --test tests/personal-memory/channels.mjs`.
The [check](../tests/personal-memory/channels.mjs) registers [native A2A](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/docs/channels/a2a.mdx#call-the-agent)
under another name. [Session snapshots](https://eve.dev/docs/guides/client/streaming#snapshot-a-session)
showed separate direct and assistant inputs. Both recall requests used the same
bank, with the assistant’s two text parts joined into one query. Each newly
eligible turn can incur recall, model context and extraction costs.

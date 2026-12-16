# Automatic personal memory

Jobber uses one [Eve 1.11.0 memory slot](../agent/memory/hindsight.ts). Keep the
[registry's explicit turn-start mapping](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/docs/memory/_parts/memory/providers.mdx#L133-L148)
because Hindsight Eve 0.3.1 also exposes a recall event outside Eve's contract.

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
Each turn replaces the previous one. Exclude delegated work and
[scheduled runs](https://eve.dev/docs/dynamic-schedules#prepare-payloads-and-destinations),
including fixed schedules that have no instance. Check the schedule at opening
and at each operation because [later input can clear it](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/packages/eve/src/execution/session/turn-step.ts#L920-L933).
A conversation creating a schedule remains eligible. Tools retain their original
scope in either mode.

Use [consumed message parts](https://eve.dev/docs/concepts/sessions-runs-and-streaming#deliveries-and-responses)
and the [admitted sender and source](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/packages/eve/src/execution/session/delivery-facts.ts#L35-L86).
Match the turn and [current caller](https://eve.dev/docs/guides/auth-and-route-protection#what-reaches-ctxsessionauth),
including the [authenticator in Eve's identity](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/packages/eve/src/kernel/principal.ts#L12-L49).
Admission exposes type, ID and issuer. Only consume authenticated conversation
messages from the local Eve, MCP and Linq channels. Ignore literal replies, hook
continuations and non-message events. Missing attribution skips automatic work.
Eve still sees imported history, authorized updates, instructions and quotes.
[Upstream MCP](https://eve.dev/docs/channels/mcp) accepts one message string.
[Jobber's Eve 1.11.0 patch](../patches/eve-1.11.0-source.patch#L153-L218) adds
`agent_send` and selected reads. Both start and send lack a separate context
field. The [caller](../skills/jobber/references/received-updates.md) sends the
question first and points Jobber to [the saved original](../agent/tools/get_notification.ts)
when needed. Any appended reference or host-added text still enters automatic
memory as caller text. Jobber cannot determine authorship within the string.

For Linq, accept a single text part only. The [0.5.1 parser](https://unpkg.com/@linqapp/chat-sdk-adapter@0.5.1/dist/message-parser.js)
combines [generated descriptions with captions](https://github.com/linq-team/linq-chat-sdk/blob/main/packages/adapter-linq/src/message-parser.ts#L154-L168).
[Eve adds a part per attachment](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/packages/eve/src/channels/chat-sdk/message-content.ts#L24-L63),
sometimes another text note. Leave that whole delivery for deliberate memory.
Separate text in the same turn still counts.

## Retrieval and capture

Following [Hindsight's speaker and context guidance](https://hindsight.ai/oss/blog/2026/06/23/structuring-chat-logs#drop-the-noise),
project one joined user message into the adapter's input. The
[adapter](https://github.com/hindsightai/hindsight/blob/a6653806c800ea3000d07f8f7a381b66fa1b0ef6/hindsight-integrations/eve/src/provider-core.ts#L135-L218)
otherwise searches all user-role text, falls back to a profile query on empty
input, and captures only the last nonempty user message.
[Queued deliveries](https://eve.dev/docs/channels#overlapping-messages) count
once each in consumption order. Capture rereads the turn for later corrections
and uses [the final reply selector](https://eve.dev/docs/concepts/sessions-runs-and-streaming)
to exclude progress. With no text reply the adapter keeps only the caller's words.
Missing settlement or no eligible caller text skips capture.

Keep the original cancellation signal, scope and operation ID.
[Eve can retry a handler](https://eve.dev/docs/memory/custom-provider#requirements).
The [adapter's asynchronous write](https://github.com/hindsightai/hindsight/blob/a6653806c800ea3000d07f8f7a381b66fa1b0ef6/hindsight-integrations/eve/src/memory-provider.ts#L89-L118)
reuses the [document ID](https://hindsight.ai/oss/developer/api/retain#document_id).
It gives Jobber no extraction receipt or exactly-once processing guarantee.
[An interrupted hook can miss a correction](https://eve.dev/docs/guides/hooks#persist-events-to-your-own-database).
Check contribution IDs against [the turn's deliveries](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/packages/eve/src/protocol/session-projection/public-view.ts#L266-L300)
after each eligible input and again at completed settlement. Compare membership
only. The selector does not guarantee consumption order. Skip an incomplete
exchange, even when that loses a usable earlier statement. The selector scans
retained delivery rows per check, with a temporary ID set for this turn.
[Hook views can prune older deliveries](https://eve.dev/docs/concepts/sessions-runs-and-streaming#deliveries-and-responses).
Verify interruption recovery and completed capture separately.
Eve 1.11.0 exposes state to the memory callbacks in
observed sessions. Recheck on upgrades because the state guide doesn't list them.

## Local check

From Jobber, run `PROBE_DIRECTORY=/path/to/private/existing/directory node --test tests/personal-memory/check.mjs`
on macOS with the installed dependencies. The [fixture](../tests/personal-memory/fixture.mjs)
keeps each build and its logs under that directory. It uses a separate home,
[authenticated Eve client](https://eve.dev/docs/guides/client), disabled schedules,
and [pre-inference cancellation](https://eve.dev/docs/guides/hooks#cancel-the-running-turn-from-a-hook).
It reads real adapter requests and [interrupts the connection](https://nodejs.org/api/net.html#socketdestroyerror)
without returning a response. A dropped recall produced one correlated socket
warning and Eve reached the model boundary. An earlier question stayed out of
recall, two queued texts reached one query in order and a literal reply generated
no capture request. Withholding the second hook left both messages in Eve and
suppressed the partial query. This check makes no model calls and cannot
establish successful replies, extraction or later readback.

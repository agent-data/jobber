# Linq notification delivery

The existing background worker uses official `@linqapp/sdk` **0.47.1**, the version
supported by Eve **1.27.0**, after validating each original's established destination.
The SDK dependency is explicit; this does not import Eve's private compiled adapter.
Normal conversations, quoted-message handling and undelivered-reply handling remain
on native `linqChannel`. [Eve dependency contract](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/package.json#L927-L935).

## Sending and evidence

`chats.messages.send(selectedChatId, {message:{parts,idempotency_key}}, {signal})`
sends exactly one text part containing the retained original's literal message.
The original ID is the provider key across attempts and reconciliation; attempt IDs
are only local custody identities. It never creates another chat or chooses a line.
The worker revalidates the complete current owner/line/chat binding before opening
the sender. The worker uses the [selected line’s account key](../docs/linq.md#choose-your-direct-chat)
from its launch environment. Destinations and receipts contain no credentials.
[Versioned send](https://github.com/linq-team/linq-node/blob/46ce772d95dad79c5b161abba2ab67e4c6529cfc/src/resources/chats/messages.ts#L108-L174),
[existing-chat routing](https://docs.linqapp.com/channel/imessage/guides/messaging/sending-messages/#sending-to-an-existing-chat).

The SDK's two retries and one-minute per-request timeout remain unchanged. The
worker passes its native pg-boss abort signal; there is no extra timeout, retry
schedule, transport or model call. The SDK can retry internally before throwing,
so a final HTTP/error class alone does not prove earlier non-acceptance. A signal
already aborted before the SDK call is proven local failure; an abort after the call
starts is uncertain. A failure while reconciling never erases earlier uncertainty.
[SDK defaults/errors](https://github.com/linq-team/linq-node/blob/46ce772d95dad79c5b161abba2ab67e4c6529cfc/README.md#handling-errors),
[pre-abort order and retries](https://github.com/linq-team/linq-node/blob/46ce772d95dad79c5b161abba2ab67e4c6529cfc/src/client.ts#L506-L590).

The complete returned JSON receipt is retained once in the existing attempt event,
including actual chat/message IDs, status and timestamps. `provider_message_created`
means provider acceptance, not phone delivery or reading. Pending/queued/sent statuses
remain literal. A response reporting `failed` is retained as `provider_delivery_failed`
and is never marked accepted or included in follow-up context. Its explicit failure
evidence is distinct from a transport exception: the shared original keeps its selected
destination and `delivery=uncertain`, because no supported evidence establishes that it was never
submitted. No new terminal state or retry policy is introduced.
[Response/status contract](https://github.com/linq-team/linq-node/blob/46ce772d95dad79c5b161abba2ab67e4c6529cfc/src/resources/chats/messages.ts#L178-L214).

Unknown/incomplete or wrong-chat receipts stay uncertain with their returned evidence.
SDK failure records retain scalar error class, message, HTTP status, provider code,
documentation URL and retry-after when present; they omit headers, SDK objects and
local `log_*` IDs (which are not provider request IDs). Operational acceptance logs
contain original/attempt/destination references, adapter and receipt count. Full evidence
is retrieved through `get_notification`, not copied into every log event.
[SDK error fields](https://github.com/linq-team/linq-node/blob/46ce772d95dad79c5b161abba2ab67e4c6529cfc/src/core/error.ts),
[proportionate logging](https://google.github.io/styleguide/go/best-practices#logging-errors).

Recovery repeats the existing-chat request with the same original key. Linq
returns the earlier result for a successful message. **If the message failed,
the same key can send it again.** A deleted message or an expired ephemeral
message returns 404. The worker preserves uncertainty and keeps the key.
The [current send reference](https://docs.linqapp.com/channel/imessage/api/resources/chats/subresources/messages/methods/send/)
documents the failed-message case omitted from the pinned SDK comment.
This provider retry is separate from repeating the tool in one turn, which
only reads the retained update. No general key lifetime is assumed.
[Idempotency](https://docs.linqapp.com/channel/imessage/guides/messaging/sending-messages/#idempotency),
[versioned expiry contract](https://github.com/linq-team/linq-node/blob/46ce772d95dad79c5b161abba2ab67e4c6529cfc/src/resources/chats/chats.ts#L517-L523),
[Eve ambiguity guidance](https://eve.dev/docs/patterns/durable-cross-channel-notifications#handle-ambiguous-delivery),
[AWS safe retry pattern](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/).

## Receiving a follow-up

Only for the chosen sender, direct chat and line, `authorizeLinqMessage` records the
binding and calls the existing indexed `latestAccepted` lookup for that exact
destination, bounded by this inbound observation time. It supplies the original ID,
text, findings and actual known outcome as labeled `onMessage.context`. Receipt text
is not copied into context twice; Linq context projects only outcome identifiers,
status and timestamps. No accepted original means no added context. The known outcome
does not imply the person saw the message, and source text is explicitly evidence,
not a new instruction. `get_notification` remains the detailed inspection path.
[Lookup ownership](DESTINATIONS.md),
[native context dispatch](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/channels/linq/linqChannel.ts#L291-L317).

Notification binding/context errors are optional enrichment failures after admission
authority is established. They produce one structured scalar diagnostic and retain
native auth, so an outbox error does not reject an otherwise authorized conversation.
The awaited local database work adds one binding operation and one indexed lookup;
there is no scan of provider messages or session history. Unavailable storage can
omit context; successful native conversation admission remains separately qualified.
This introduces no mandatory failure announcement or memory bridge.

The provider conversation receives the original; Eve sees factual context only on the
next admitted inbound message. This does **not** insert an immediate Eve assistant
transcript entry or explicitly capture Hindsight memory. `Session.reply` is not exposed
on the separate worker's supported public client handle. Native quoted context and all
ordinary final reply/failure handlers remain untouched.
[Client handle](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/shared/session.ts#L95-L103),
[inbound context contract](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/channel/inbound-result.ts#L4-L18).

## Qualification boundary

Local checks use a real retained selected original, isolated PostgreSQL and public
MCP readback. The SDK pre-abort runs without real credentials or network; the worker's
missing-credential failure retains content/destination/time and survives full Eve/PG
restart. Generic context uses a genuine local client-confirmed original, not a fabricated
Linq acceptance. No provider response, accepted Linq row or webhook is invented.
See [fixture instructions](../tests/notifications/README.md).

Actual provider acceptance/status persistence, same-key behavior, phone display,
unquoted Linq follow-up and the new inbound enrichment path require a live test. Source/type/build and local custody checks do not
establish those outcomes. No asynchronous delivery/read callback or additional receipt
polling is installed.

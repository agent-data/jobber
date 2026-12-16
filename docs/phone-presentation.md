# Phone presentation

[The native phone instruction](../agent/instructions/phone.ts) adds concise replies, brief plans, and useful progress guidance to ordinary Linq conversations. Guided [enrollment](linq.md) targets iMessage. The 25–50-word target permits shorter replies and necessary detail. It does not truncate output, split replies, impose token limits, or calculate SMS segments.

## Native instruction contract

Eve 1.11.0 discovers `agent/instructions/phone.ts` beside the unchanged root `agent/instructions.md`. The root remains first. `defineDynamic` checks the current channel before each ordinary model call. `isChannel(ctx.channel, linq)` uses the imported authored channel's identity. It does not guess an adapter name. Linq receives a system instruction. Other channels receive `null`, which contributes nothing.

This uses the maintainer's native pattern for channel-dependent instructions. The constant predicate needs no memo, model call, network request, database read, or sandbox operation. System instructions stay outside conversation history. They apply while the resolver returns them. Eve does not run this resolver for compaction summaries or automatic model-routing calls. See [instruction composition](https://eve.dev/docs/instructions#split-instructions-across-a-directory) and [dynamic capability lifecycle](https://eve.dev/docs/guides/dynamic-capabilities#dynamic-instructions).

Versioned owners are [the instruction definition](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/packages/eve/src/public/instructions/index.ts) and [authored-channel matching](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/packages/eve/src/channel/instrumentation.ts#L60-L83). This keeps channel presentation separate from Jobber's shared identity, judgment, evidence, memory, and proactivity instructions.

The instruction does not style notifications composed in another channel or a scheduled session. Shared notification storage and original-message replay remain unchanged. The [native renderer correction](../patches/LINQ.md) restores paragraph and list separators.

## Agent-written progress

[The Linq channel](../agent/channels/linq.ts) posts nonempty `pendingToolCallMessage` text when a top-level `call.requested` event consumes that buffer. It clears the buffer before starting the optional post. Call-owned nested events leave it alone. With no authored text, it sends no progress message. It posts no automatic tool label, fallback name, or per-call completion message.

This uses Eve's native completed narration. Linq sets `streaming: false`. The completed-narration handler retains the first nonempty physical line, with surrounding whitespace removed. Its no-anchor path does not post that narration. The next top-level call normally uses the buffered text for typing status, which Linq ignores. The existing event override now delivers that authored text as an ordinary message. See [pinned Linq construction](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/packages/eve/src/channels/linq/linqChannel.ts#L132-L146), [narration and final replies](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/packages/eve/src/channels/chat-sdk/chatSdkChannel.ts#L563-L648), and [first-line selection](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/packages/eve/src/channels/chat-sdk/chatSdkChannel.ts#L670-L676).

The override uses `thread.post({ markdown: progress })`, the same representation as native assistant replies. The maintained adapter renders supported formatting and links. This follows the maintainer's [event override and delivery pattern](https://eve.dev/docs/channels/chat-sdk/reference#delivery), [public thread context](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/packages/eve/src/channels/chat-sdk/chatSdkChannel.ts#L147-L173), and [Chat SDK Markdown contract](https://chat-sdk.dev/docs/api/postable-message#postablemarkdown). A plain string would bypass Markdown conversion.

The phone guidance asks for one short paragraph per useful update. That fits the native first-line buffer but does not enforce model compliance or preserve every line of narration. The real phone check must compare authored and delivered text. Any loss of meaningful content remains a discrepancy to resolve at the supported delivery boundary. This change adds no truncator, summarizer, or completed-content override.

Progress explains an intended action, meaningful finding, change of approach, delay, or blocker. It uses the existing model's opportunity to write between work steps. It cannot continue during a blocked call and follows no fixed timer. These retained messages may notify the phone. Raw tool arguments, results, credentials, and private reasoning do not belong in progress text. Foreground progress does not use `notify_user` and does not replace the final answer.

## Background delivery and typing

The selected policy remains native background delivery through `ctx.waitUntil`. Later handlers, hooks, and model work do not wait for the optional post. Eve drains registered work before the owning step or model call ends and can wait up to 30 seconds there. It then logs a timeout and continues without cancelling the send. Progress can therefore arrive after another update or the final answer. This policy does not promise zero added latency, ordering, delivery, or exactly-once effects. See [Eve’s background contract](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/packages/eve/src/channel/background-work.ts).

The embedded SDK retains its one-minute request timeout and two retries. Eve exposes no per-post timeout override here. Jobber adds no timeout, retry worker, queue, outbox, sender, or scheduler. These are unchanged [SDK 0.47.1 contracts](https://unpkg.com/@linqapp/sdk@0.47.1/src/client.ts), not measured outage behavior.

The override preserves native ownership, buffer cleanup, typing, the 80-character typing-status limit, and `isNotImplemented` handling. Public labels remain only as native typing fallback when no narration exists. Tool visibility affects that fallback, not authored progress. Other native handlers, including completed-content and final-reply failure handling, remain unchanged. See [native handler behavior](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/packages/eve/src/channels/chat-sdk/chatSdkChannel.ts#L501-L652).

Linq ignores typing status text and [clears typing on every sent message](https://docs.linqapp.com/channel/imessage/guides/chats/typing-indicators/#keeping-the-indicator-visible). A progress message can clear dots while work continues. Jobber does not restart typing after delayed background completion, which could show dots after the answer. SMS does not display typing indicators.

## Evidence and failure handling

One `linq.progress.posted` event records native session, call, thread, and returned message IDs plus timestamp and send duration. It means the native post resolved, not that the recipient received or read it. One `linq.progress.failed` warning records the same correlation without a message ID, plus error name and numeric HTTP/provider codes when available. The optional post catches its rejection. It does not mutate channel state after background settlement or replace the final-answer path.

SDK errors can contain response bodies and nested causes. The warning excludes those objects, free-form error messages, authored text, tool values, and credentials. This retains the existing console capture and [owning-boundary logging pattern](https://google.github.io/styleguide/go/best-practices#logging-errors). The [SDK error definition](https://unpkg.com/@linqapp/sdk@0.47.1/src/core/error.ts) establishes the numeric fields. Native channel-handler exceptions are otherwise [logged and swallowed by Eve](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/packages/eve/src/channel/adapter.ts#L149-L178).

Each consumed nonempty buffer can add one native post and one small outcome event, plus SDK retries. Concurrent calls can have concurrent pending posts. Their text and correlation metadata remain in memory until settlement. No extra model call or persistent progress store is added. The live journey must measure actual message count, arrival order, delay, and phone notifications.

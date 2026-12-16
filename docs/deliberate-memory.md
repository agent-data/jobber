# Deliberate personal memory

The [Hindsight slot](../agent/memory/hindsight.ts) adds [two tools](../agent/lib/hindsight-tools.ts)
to the adapter's reflection tool. [Eve 1.11.0 scopes and names provider tools](https://eve.dev/docs/memory/custom-provider#tools)
for each caller. [Hindsight Eve 0.3.1](https://hindsight.ai/oss/sdks/integrations/eve#scope--bank)
resolves the same connection and bank from that scope for all three, including
the single-user bank override. A pinned bank shares memory across scopes.
Resolving the tools makes no request. A [factory error](https://eve.dev/docs/memory/custom-provider#failure-behavior)
would fail the turn before inference.

* `hindsight__recall({ query })` returns [ranked results](https://hindsight.ai/oss/developer/api/recall#types)
  with ID, text, type and context. Observations can synthesize multiple facts.
  The [1,024-token budget](https://hindsight.ai/oss/developer/api/recall#max_tokens)
  covers fact text only, so omit bulk metadata. Keep the adapter's mid
  search budget and 15-second deadline. Its [client](https://github.com/hindsightai/hindsight/blob/a6653806c800ea3000d07f8f7a381b66fa1b0ef6/hindsight-integrations/eve/src/client.ts#L176-L213)
  converts every recall 404 into empty results, even for a misconfigured endpoint.
* `hindsight__reflect({ question })` keeps the [adapter's synthesized answer](https://hindsight.ai/oss/developer/api/reflect).
  [Eve reports thrown errors](https://eve.dev/docs/tools#when-a-tool-throws)
  to the model. All three tools pass the execution signal through, preserve
  [cancellation](https://nodejs.org/api/globals.html#abortsignalthrowifaborted)
  and omit private HTTP paths and bodies from failures. Before throwing a safe
  message, record one [private warning](automatic-memory.md#unavailable-memory)
  with [Eve's call ID](https://eve.dev/docs/tools#the-ctx-parameter) and a safe
  reason. Caller cancellation propagates without a warning.
* `hindsight__retain({ discovery, basis })` submits one qualified finding or correction.
  [Strict Zod 4 schemas](https://zod.dev/api#zstrictobject) keep bank selection,
  authorship and IDs outside model arguments. [Speaker labels and context](https://hindsight.ai/oss/blog/2026/06/23/structuring-chat-logs)
  attribute the report to Jobber. The basis is Jobber's account of the evidence.
  Verify references against the originals. [Schedule metadata](https://eve.dev/docs/dynamic-schedules)
  identifies execution origin. A run supplies no fresh user testimony.
  [Hindsight](https://hindsight.ai/oss/developer/api/retain#timestamp) defaults
  the timestamp to ingestion time. Include the actual event date in the basis.

The [session and call pair](https://eve.dev/docs/tools#start-channel-sessions-ctxto)
identifies one [replaceable document](https://hindsight.ai/oss/developer/api/retain#document_id).
New calls have new IDs, even for unchanged words. Skip unchanged information.
The client discards the receipt and lacks [queue deduplication](https://hindsight.ai/oss/developer/api/retain#safe-retries-with-operation_id).
An interrupted submission is uncertain. Avoid blind retries. A `submitted`
result includes the document ID. Verify [completion](https://hindsight.ai/oss/developer/api/operations),
extracted facts and later retrieval separately.

## Scheduled work

[Creating a wake-up](../agent/tools/daily_wake_up.ts) saves its task in the
[schedule payload](https://eve.dev/docs/dynamic-schedules#prepare-payloads-and-destinations).
[Running it](../agent/schedules/tasks.ts) uses the current compiled
[system instructions](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/docs/instructions.mdx#L17-L26)
and [on-demand skill](https://eve.dev/docs/skills#how-loading-works).
The standing rule belongs in those instructions so existing tasks keep their
text and timing. The [wake-up procedure](../agent/skills/maintain-search/SKILL.md)
asks for a focused lookup before deciding on search work. This is agent
guidance. A successful dispatch alone cannot establish that the check ran.

Keeping tools available while skipping automatic reads and writes follows
[Hindsight's cron pattern](https://hindsight.ai/oss/sdks/integrations/hermes).
It avoids repeated task text but requires the agent to choose what to save.
Check evidence and any personal memory call in an earlier step because
[turn-ending tools](https://eve.dev/docs/tools#end-the-turn-after-a-tool-call)
can prevent the model from seeing results in the same step. Personal memory
failure must leave [notification custody](../notifications/README.md) independent.

## Local check

Use the [isolated setup](automatic-memory.md#local-check) with
`node --test tests/personal-memory/tools.mjs`. The [check](../tests/personal-memory/tools.mjs)
observes the actual slot in a session, then uses identifiers from
[direct Eve calls](https://eve.dev/docs/channels/custom#describe-the-agent-and-run-tools-directly)
to exercise the provider without inference. Dropped connections showed the same bank
and repeatable submission payload. A held connection with a short test deadline
produced a timeout distinct from a dropped socket. The isolated Eve server's real
404 exposed only the reflection failure and status. Cancelled calls made no
requests and emitted no warnings. Successful extraction, scheduled tool use
and conversational recall require separate end-to-end checks.

With the same `PROBE_DIRECTORY`, run `node --test tests/personal-memory/schedule.mjs`.
The [check](../tests/personal-memory/schedule.mjs) uses
[loopback development mode](https://eve.dev/docs/reference/cli#eve-dev) and
[Eve's manual dispatch](https://eve.dev/docs/schedules#trigger-a-schedule-while-iterating),
as in [Eve's evaluation targets](https://eve.dev/docs/evals/targets).
An ordinary message triggered one real adapter request. Two fixed schedule
dispatches through Jobber's schedule channel delivered the full wake-up task.
Both [session streams](https://eve.dev/docs/guides/client/streaming#handle-event-types)
reached `model.requested` and cancelled before inference with no further requests.
This isolates automatic recall. Verify dynamic scheduling, actual tool choices,
completed quiet and update turns, and capture separately with authorized services.

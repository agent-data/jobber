# Notification custody

[Linq](LINQ.md) and [Telegram](../docs/telegram.md#how-jobber-handles-delivery) use the same original store and worker. Each provider has its own receipt and recovery rules.

[OpenClaw](OPENCLAW.md) and [Hermes](HERMES.md) have separate destinations for direct delivery and assistant actions. An admitted action can still fail or finish silently.

Claude session-scoped delivery uses the same original store. See [Claude Channels](CLAUDE.md) for its distinct confirmation and replay contract.

The main agent calls `notify_user` to save a finished proactive update. It records
the original text, time, ordered evidence IDs, requested destination and source
before routing. `get_notification` shows the selected destination or the reason
routing stopped, along with any attempts and receipts. A saved record alone
cannot establish host acceptance, display or reading.

Use [`ctx.to(...).send(...)`](https://eve.dev/docs/tools#start-channel-sessions-ctxto)
when the agent should continue work on another channel. For finished text the
existing worker uses the selected provider’s send operation. On terminal it
[posts a literal reply](https://eve.dev/docs/channels/custom#channel-operations-and-session-handles)
to the bound session without inference. The [terminal route](../agent/channels/terminal.ts)
records admission separately from the completed reply.

```mermaid
flowchart LR
  A[Native notify_user] --> B[Commit unresolved original]
  B --> R[Resolve established destination]
  R --> U[Blocked: readable, no job]
  R --> S[Atomically select and admit dispatch]
  S --> Q[Native per-owner pg-boss queue or Events publication]
  B --> G[get_notification]
  Q -. actual outcome .-> G
```

[Destination bindings and routing](DESTINATIONS.md) owns discovery, setup evidence,
current enrollment, custody-first selection and queue compatibility.

## Capture and identity

Jobber uses [Eve 1.11’s conditional turn completion](https://eve.dev/docs/tools#end-the-turn-after-a-tool-call).
The predicate receives only the successful tool result. The original therefore
keeps the serving channel kind alongside the native session, turn, call and
schedule. It excludes channel metadata and continuation tokens.

- In a live conversation Jobber can answer where asked, normally using another
  model step. A [handler schedule](https://eve.dev/docs/schedules#handler-form-run)
  can also post its reply to an ordinary channel.
- A save ends unattended work on [Jobber’s private channel](../agent/channels/schedules.ts)
  or an [Eve schedule without a channel](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/packages/eve/src/channel/schedule.ts#L241-L258),
  including when delivery is blocked. We require schedule provenance and match
  the [serving channel](https://eve.dev/docs/guides/hooks#scope-side-effects-to-a-channel).
  A missing source leaves the turn open. The destination never controls the reply.
- An unattended check with nothing to report uses [`no_reply`](https://eve.dev/docs/concepts/built-in-tools#no_reply)
  and creates no original. [Delegated helpers](https://eve.dev/docs/tools#hide-a-tool-from-delegated-agents)
  return findings to the main agent, which decides whether to send an update.

Finish evidence saves and schedule changes first. [Eve runs sibling calls](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/docs/tools/_parts/tools/labels-streaming-deferral-ctx-to.mdx#L119-L129)
but can end the turn before the model sees their results. A failed call cannot
end the turn on its own. If a save throws, inspect `get_notification` before
retrying. A lost database acknowledgment can leave admission uncertain.

One session and turn identify one combined update. The same text and ordered
finding IDs return its latest state even if the proposed destination changes.
A correction requires a new turn. This follows [Eve’s outbox pattern](https://eve.dev/docs/patterns/durable-cross-channel-notifications)
and [safe retry guidance](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/).
[Direct tool calls](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/packages/eve/src/execution/invoke-tool.ts#L245-L263)
each create a virtual turn. The [local checks](../tests/notifications/README.md)
exercise persistence and source decisions separately from live model behavior.

After unresolved custody commits, selected destination and native job commit through one checked-out PostgreSQL client using
the pg-boss 12.41.0 `db.executeSql` adapter. Network effects are outside that transaction.
The transactional outbox cannot guarantee exactly-once delivery. Queue jobs contain
only the original ID. Native job deletion never deletes original text or attempts.
[pg-boss adapters](https://pgboss.io/api/adapters),
[same-client transactions](https://node-postgres.com/features/transactions),
[AWS outbox pattern](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html).

The transaction owns its checked-out client's error event. It propagates connection
and rollback errors, then destroys a broken connection through native `release(true)`.
An actual backend termination exposed a second socket error while rollback awaited;
the pool's idle listener is absent during checkout. The scoped handler prevents an
unhandled event from hiding the public tool error; it does not suppress the failure.
[Client errors](https://node-postgres.com/apis/client#error),
[pool ownership and disposal](https://node-postgres.com/apis/pool#releasing-clients).

## Configuration and recovery

Keep host receivers in `notifications.destinations` in `$JOBBER_HOME/config.json`. Preserve the older singular `notifications.destination` and its `legacyRef` for existing tasks. [Connection and receiver identity](DESTINATIONS.md#connections-and-receivers) explains compatibility. Interactive terminal sessions, authorized Linq chats and paired Telegram chats use saved bindings and need no extra host entry. New tasks have no implicit default recipient.

A selected Codex destination must supply `kind`
(`codex`), `executable`, `codexHome` and `threadId`; `sqliteHome` records an explicitly
selected storage location when applicable. Setup must establish the actual owner,
store and thread. The executable is transport configuration, not recipient identity.
The defaults do not imply a personal Codex installation, compatible version or valid
recipient. Existing build/config reporting records requested versus built values;
rebuild after a settings change. The `notifications.recoveryCron` expression defaults to `*/5 * * * *`.
Override it with `JOBBER_NOTIFICATION_RECOVERY_CRON`. Native preview validates it before build.

The existing scheduler process owns startup recovery, the native recurring recovery
schedule (`missed: 'once'`), and delivery workers. Recovery and the background delivery queue are independent of a singleton default.
Claude receivers own recipient-scoped queues; Events uses its existing publication path.
Unresolved originals are excluded from all dispatch and recovery. A different or revoked
recipient leaves selected content and attempts retained without retargeting. Current host
transport configuration may be repaired without changing recipient identity. Legacy native
jobs keep their queue and prior single authorized owner; see the compatibility contract.
[Native catch-up scheduling](https://pgboss.io/api/scheduling#catch-up-after-an-outage).

Five minutes is an adjustable operational latency/cost default, not model research
frequency or user interruption preference. It implies 288 scheduled ticks/day when
enabled. A native recovery pass visits indexed pending identities in pages of 100,
with no backlog cutoff, and reads each native job under the original's row lock.
Created/retry/active jobs stay with their native owner; failed jobs use `boss.retry`,
which extends the native retry limit by one and renews eligibility. Missing or completed
execution gets a new job referring to the same original. A currently cancelled native
job is left cancelled. After native retention removes it, missing-job recovery can
replace it: this is not durable notification cancellation, and no notification-cancel
API is provided here. Host explicit-stop behavior requires separate qualification.
Originals with accepted host custody or a durable Events publication are excluded from recovery.
[Native retry](https://pgboss.io/api/jobs#retry-name-id-options),
[pinned retry/retention implementation](https://github.com/timgit/pg-boss/blob/1867b043fde7cf79c5cadd24a955e3478a391b89/src/plans.ts),
[row locks](https://www.postgresql.org/docs/18/explicit-locking.html#LOCKING-ROWS),
[partial indexes](https://www.postgresql.org/docs/18/indexes-partial.html).

The partial index adds `routing_state='selected'` to that same literal predicate under `notification_pending_v3`.
Startup creates it and drops the obsolete `notification_pending` and `notification_pending_v2` indexes in one
checked-out transaction. Changing `IF NOT EXISTS` under the old name would not update
an installed predicate. The fixed replacement name makes later starts reuse the index.
Originals, publications, attempts and receipts are unchanged. Native rollback retains
the prior index if upgrade fails; the initializer propagates that failure.
[CREATE INDEX](https://www.postgresql.org/docs/18/sql-createindex.html),
[DROP INDEX](https://www.postgresql.org/docs/18/sql-dropindex.html).

Normal runtime startup owns preparation before Eve/scheduler consumers start; it refuses
an already-running named database. No second initializer or migration service is added.
Ordinary CREATE blocks writers; DROP briefly blocks readers and writers until commit.
The first upgrade scans retained rows and temporarily holds both indexes; future starts
do not rebuild. This startup tradeoff avoids concurrent-index partial-failure machinery.
The earlier v2 isolated upgrade preserved the actual retained Events original and all schema
row digests. The old plan filtered that published row from the broader index. The corrected
index is valid/ready and excludes it; PostgreSQL naturally chose a sequential scan for this
one-row table. That earlier first initialization was 16.9ms, including a deliberately held
read lock; 7.6ms remained after release. Reinitialization took 2.2ms with unchanged index OID.
These small-data checks do not establish large-backlog latency or nonblocking migration.
[Lock semantics](https://www.postgresql.org/docs/18/explicit-locking.html#LOCKING-TABLES),
[EXPLAIN](https://www.postgresql.org/docs/18/using-explain.html).

The locked recovery read projects only `routing_state`, `delivery`, `queue_name` and `queue_job_id`; original text,
findings and provenance are loaded for dispatch/inspection, not for each recovery tick.
This keeps the same transaction and row-lock semantics while avoiding payload transfer
and JSON decoding proportional to pending message bytes.
[PostgreSQL 18 select-list contract](https://www.postgresql.org/docs/18/queries-select-lists.html).

Attempt metadata is separate from the immutable authored content. Before a possible
external send, the application commits the attempt identity, history boundary and
uncertain state. The next attempt must reconcile uncertainty using the same
identity. [Linq may retry a failed message under the original key](LINQ.md#sending-and-evidence).
A missing receipt alone never authorizes a fresh key or a different recipient.
[Safe retry reasoning](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/).

The delivery handler passes its actual pg-boss `job.signal` to the owned Node subprocess.
It checks cancellation before spawn and protocol requests, rejects pending requests on
native failure, and awaits the separate child `close` event before releasing ownership.
The first error is retained: a later close event must not replace the native `AbortError`
and its cause. Normal cleanup still closes stdin. No additional timeout or kill escalation
is introduced; a child that ignores native termination can still delay cleanup. Cancellation
cannot retract a submitted host effect, so an interrupted enqueue remains uncertain.
[pg-boss worker cancellation](https://pgboss.io/api/workers#work-name-handler),
[Node 26.14 spawn and close](https://github.com/nodejs/node/blob/v26.14.0/doc/api/child_process.md#child_processspawncommand-args-options),
[native abort cause](https://github.com/nodejs/node/blob/v26.14.0/lib/child_process.js#L772).

If recording an attempt failure also fails, that evidence-write error stays in the current
`AggregateError`; a cleanup failure wraps that aggregate without dropping either cause.
When the handler still owns native settlement, pg-boss serializes the nested `errors` and
`cause` into job output through its installed `serialize-error` 13.1.0. A previously expired
or lost claim cannot overwrite newer native settlement. This is source-established error
retention, not an observed simultaneous delivery/evidence/cleanup failure.
[Native failure settlement](https://github.com/timgit/pg-boss/blob/1867b043fde7cf79c5cadd24a955e3478a391b89/src/manager.ts),
[native aggregate semantics](https://tc39.es/ecma262/multipage/fundamental-objects.html#sec-aggregate-error),
[error serialization](https://github.com/sindresorhus/serialize-error/blob/84eb6cfd6a5538c20dbb522d0d2947d37a0799fd/index.js).

## Codex contract and qualification boundary

The adapter source uses the public experimental JSONL App Server protocol: initialize,
metadata read, queue/add, queue/list and items/list. It does not create/resume a thread,
start/steer a turn, modify a private database, create an assistant bubble, or install
a daemon. A discovered shared control endpoint must use its supported owner connection;
this stdio candidate must not bypass it. Configuration, authentication and model choice
remain Codex-owned.
[Protocol and Node client example](https://learn.chatgpt.com/docs/app-server),
[native discovery guard](https://github.com/openai/codex/blob/097a2c3a077df104c771fd85e4707ed8030b0579/codex-rs/tui/src/session_queue_commands.rs#L33).

Native schema/source inspected: Codex 0.174.0-alpha.17,
`097a2c3a077df104c771fd85e4707ed8030b0579`. Queue/add inserts before returning a native
queue ID. `clientUserMessageId` is correlation, not deduplication. The adapter compares
actual returned or observed input with the exact original envelope. Queue/history
absence is uncertain because those reads are not atomic. Positive custody ends
delivery recovery; it does not establish display. Item pagination stops at a saved
pre-send boundary; it does not fall back to repeated full-rollout turns/list scans.
[Queue ingress](https://github.com/openai/codex/blob/097a2c3a077df104c771fd85e4707ed8030b0579/codex-rs/app-server/src/request_processors/thread_queue_processor.rs#L81),
[native queue storage](https://github.com/openai/codex/blob/097a2c3a077df104c771fd85e4707ed8030b0579/codex-rs/state/src/runtime/queued_items.rs#L79),
[history owner](https://github.com/openai/codex/blob/097a2c3a077df104c771fd85e4707ed8030b0579/codex-rs/app-server/src/request_processors/thread_processor.rs#L3819).

At this source pin, queue/add rejects an archived stored thread in `require_thread`,
before insertion. The adapter marks only that exact `-32600` target-specific archive
message as definitely unsent, alongside the existing queue-capacity/method-not-found
rejections. Other invalid-request/internal errors remain uncertain. Metadata/history
reads can succeed for an archived thread, so they do not establish queue eligibility.
The rejection and original stay retained; the adapter does not unarchive the destination.
After an authorized repair of the same recipient, native retry/recovery can submit the
pending original. This behavior is source-supported and needs real host qualification;
recheck the exact classifier when changing Codex versions.
[Archived rejection before enqueue](https://github.com/openai/codex/blob/097a2c3a077df104c771fd85e4707ed8030b0579/codex-rs/app-server/src/request_processors/thread_queue_processor.rs#L267),
[metadata includes archived threads](https://github.com/openai/codex/blob/097a2c3a077df104c771fd85e4707ed8030b0579/codex-rs/app-server/src/request_processors/thread_processor.rs#L3360).

The envelope labels external Jobber content and preserves its text/time and evidence
references. Originating Eve sessions are provenance, not `agent_get` invocation IDs.
Follow-up uses the caller's existing Jobber invocation or a normal new conversation
and the saved evidence tools. Queuing itself needs no model call; consumption may run
the destination model and tools under its existing configuration.

Observed supporting evidence: real authenticated MCP discovery, persistence and
readback; full Eve/PostgreSQL restart; transaction rollback and public correlated
failure after native backend termination; native failed-job retry and missing-job
replacement with unchanged original; installed native schema generation. No fake
host receipt or fabricated destination was used. No Codex runtime or queue submission
has been exercised. Same-store Desktop consumption, explicit-stop/busy/reopen behavior,
uncertain-effect reconciliation and normal model-driven follow-up remain unqualified.

Review-fix supporting checks used the retained original and native job: recovery returned
only its two required metadata fields and left the original unchanged. A real isolated
pg-boss shutdown propagated `job.signal` to a harmless authored Node child; its AbortError
retained the native cause and the handler settled after actual SIGTERM closure. An already
aborted signal also rejected adapter opening before spawn. The child was not Codex and
provided no protocol replies. Actual Codex cancellation and archived-recipient recovery
remain part of later host qualification.

## Cost and investigation

For N originals of average B bytes, E retained attempt-evidence bytes and P pending originals,
application storage is O(NB + E), including native failed-response bodies where needed.
A recovery pass returns O(P) identities and per-original native metadata with bounded
page memory. Accepted and published originals are excluded from the pending index.
Each page still requires native index traversal; PostgreSQL may choose a sequential scan
on a small table. One real pending-job pass measured about 2.1 ms on isolated local PG18.7;
this is not a loaded-system estimate. Text serialization is O(B) with overlapping
Node/JSON/native buffers. A native process per attempt adds startup memory/time that
has not been measured; no pooling or new concurrency policy is inferred.

Uncertain history lookup costs depend on intervening history and native storage.
Keep pages bounded and preserve cursors; do not call pagination proof of cheap server
work. Normal operational events use original/attempt IDs, outcomes and actionable
errors. Text lives once in the original; host receipts and attempt events are retained
in PostgreSQL. `get_notification` intentionally returns that original's evidence, so
its response grows with the original and its attempts, not the whole notification history.

## Additional native adapters

[OpenCode](OPENCODE.md) uses client-only noReply ingress into the selected V1 session.
[MCP Events](EVENTS.md) publishes retained originals through a separate modern stdio endpoint.
Events publication is producer custody. It does not call the host-acceptance transition.

## Local assistant webhooks

The ordinary worker uses one POST per attempt. For [literal loopback addresses](https://nodejs.org/api/url.html#urlhostname), a single-origin [Undici 8.12.4 Client](https://github.com/nodejs/undici/blob/v8.12.4/docs/docs/api/Client.md) supplies the [fetch dispatcher](https://nodejs.org/api/globals.html#custom-dispatcher). With [environment proxy support](https://nodejs.org/api/cli.html#node_use_env_proxy1) enabled, default fetch reached the proxy port in a local refusal check. The scoped client reached each chosen port and closed with its attempt. Other network destinations retain normal proxy behavior, including older Hermes settings.

[Redirects fail](https://developer.mozilla.org/en-US/docs/Web/API/Request/redirect) and the worker’s signal cancels the request. A [refused connection](https://nodejs.org/api/errors.html#common-system-errors) or cancellation before submission leaves the original pending. Response loss and unrecognized receipts preserve uncertainty. The worker reads the response once and retains native receipt or failure evidence with the attempt. Keep the database private. Routine logs omit credentials, headers and bodies. Each attempt costs linear work and temporary memory in message and response bytes. Host actions and downstream delivery have separate costs.

[Local checks](../tests/notifications/README.md#assistant-receivers) exercised explicit selection, connection refusal and restart readback. All three webhook paths sent an authenticated request to an isolated local socket. Closing it after receipt without returning an answer left the outcome uncertain and reconciliation sent nothing else. These checks cannot establish admission, provider delivery, display or follow-up.

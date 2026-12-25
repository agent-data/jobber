# Standard MCP Events producer

This is a separate stdio endpoint using **@modelcontextprotocol/server 2.5.0**, protocol **2026-07-28**,
and beta **io.modelcontextprotocol/events** at spec commit `20c68d9b665e4c3325295246fcf5789002cd2352`.
[Claude Channels](CLAUDE.md) uses a separate SDK and protocol version. Ordinary Eve conversation MCP is unchanged.

## Supported native surface

The [normative Events contract](https://github.com/modelcontextprotocol/ext-events/blob/20c68d9b665e4c3325295246fcf5789002cd2352/specification/beta/events/events.mdx)
defines discovery, catalog, push, cursor, heartbeat and cancellation semantics.
The producer offers `jobber.notification` with push delivery and no subscription arguments.
Its process is bound to one configured destination. Subscription input is not destination authorization.
Local OS process authority and existing private runtime storage credentials own access.
The destination label cannot attest the receiving host's conversation ID. Only associate a command with its intended receiving conversation. Two subscribers using the same command can both receive its updates. Separate commands select separate histories, even with identical local IDs across connections.

[Subscription permission](https://github.com/modelcontextprotocol/ext-events/blob/537c03d0815f422ce2b347651185164d53abbd32/specification/beta/events/events.mdx#authorization) follows the active [launch snapshot](DESTINATIONS.md#authority-and-observation). A pending edit cannot change it. Each publication checks the selected recipient and replay filters by its exact reference. A managed stop shuts down PostgreSQL, ending the stream through the owned listener. Reconnect uses the ready runtime and requires the receiver again. The client still owns cancellation and its saved cursor.

The released [extension API](https://github.com/modelcontextprotocol/typescript-sdk/blob/afbf9de8303246c7af7a60fa5baa5c85fe6e20db/docs/advanced/extensions.md)
and [custom method API](https://github.com/modelcontextprotocol/typescript-sdk/blob/afbf9de8303246c7af7a60fa5baa5c85fe6e20db/docs/advanced/custom-methods.md)
provide typed handlers and related notifications. The official
[reference server](https://github.com/modelcontextprotocol/servers/blob/e849e7cd19678b358ec1cd0465a74e122b6443c1/src/everything/server/events.ts)
uses the same supported mechanism. No unreleased helper, protocol fork or synthetic reference event is used.
Exact pins isolate the experimental extension API from minor-version changes.

[serveStdio](https://github.com/modelcontextprotocol/typescript-sdk/blob/afbf9de8303246c7af7a60fa5baa5c85fe6e20db/docs/serving/stdio.md)
owns wire dispatch, cancellation and EOF. `legacy:'reject'` selects the extension's required modern boundary.
The [client](https://github.com/modelcontextprotocol/typescript-sdk/blob/afbf9de8303246c7af7a60fa5baa5c85fe6e20db/docs/protocol-versions.md)
default remains legacy. SDK consumers need `versionNegotiation:{mode:{pin:'2026-07-28'}}` or supported modern discovery.
The native negotiation can spawn a short probe sibling before its session process.

## Durable order and shared ownership

```mermaid
flowchart LR
  A[Eve notify_user] --> B[Commit unresolved original custody]
  B --> R[Resolve policy and established destination]
  R --> P[Atomically select Events destination and publish position]
  P --> C[PostgreSQL committed Events history]
  R --> U[Retained blocker without publication]
  C --> D[Native Events stream]
  D --> E[Consumer-owned saved cursor]
  E -->|reconnect| C
```

Original custody commits first, before policy or destination resolution. As specified in
[the shared two-stage custody contract](DESTINATIONS.md#custody-and-selection), only a selected
Events original receives a position. The second checked-out transaction locks that original,
selects its destination, updates one counter row, inserts its publication, and records `published`
atomically. A failed publication transaction preserves the earlier unresolved original without
a publication position; it does not roll back custody or automatically release it later.
Existing selected Codex/Claude records remain unchanged. A real `NOTIFY` wakes active publishers after commit.
Events needs no unused pg-boss delivery job. Other adapters keep their native jobs and recovery.

An ordinary [sequence](https://www.postgresql.org/docs/18/functions-sequence.html) or creation timestamp
can precede commit. A later allocated value could commit first and cause skipped originals.
A counter UPDATE holds a conflicting [row lock](https://www.postgresql.org/docs/18/explicit-locking.html#LOCKING-ROWS)
through transaction end. [Read Committed](https://www.postgresql.org/docs/18/transaction-iso.html#XACT-READ-COMMITTED)
then updates the latest committed row. Thus visible positions form a committed prefix.
This is an application of the existing [transactional outbox pattern](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html),
not an official MCP storage recipe. It serializes a short local publication section. No network send runs inside it.

Replay first captures committed high-water position H. Indexed pages drain only `(cursor,H]` for the selected destination.
After that interval is checked, a heartbeat can advance to H. Reading a newer head after an empty page would create a skip race.
Bigint positions remain strings outside PostgreSQL. Cursors bind store identity, destination and position.
The cursor can also retain an explicitly requested time floor for its initial bounded replay interval.

[LISTEN](https://www.postgresql.org/docs/18/sql-listen.html#SQL-LISTEN-NOTES) is committed before the first history read.
[NOTIFY](https://www.postgresql.org/docs/18/sql-notify.html) is only a wake signal; database history supplies every original.
The listener retains a wake generation, not payload copies. Heartbeats also requery history.
Per-stream work awaits native transport backpressure. It never queues the whole backlog in memory.

## Cursor, evidence, and failure meaning

Null or missing cursor means now. The actual consumer must save its first active cursor before notifications begin.
No consumer cursor means no standard claim of offline replay before that subscription.
A supplied `maxAgeMs` is a consumer-selected replay bound and reports possible gaps through `truncated`.
Without it, Jobber imposes no retention ceiling or total backlog limit. The 50-row page bounds working memory only.

`published` means producer custody. Standard Events has no processing or display acknowledgment.
Each stream records the presented cursor. Each attempted occurrence records its identity and whether the notify call resolved.
The SDK [stdio write](https://github.com/modelcontextprotocol/typescript-sdk/blob/afbf9de8303246c7af7a60fa5baa5c85fe6e20db/packages/server/src/server/stdio.ts#L186)
uses stdout acceptance/drain, not consumer acknowledgment. Its
[closed instance channel](https://github.com/modelcontextprotocol/typescript-sdk/blob/afbf9de8303246c7af7a60fa5baa5c85fe6e20db/packages/server/src/server/serveStdio.ts#L175)
can resolve without writing. Consequently `write_resolved_at` means call resolution only.
The shared host `accepted` transition is never used for Events. Replay depends on the supplied cursor, not prior send status.

Source/error evidence lives in the existing notification schema. Operational logs carry IDs and outcomes, not original bodies.
Unchanged heartbeats do not create durable evidence rows. Native timestamp objects become ISO strings at the public Eve boundary.
Cancellation closes stream activity. EOF closes native transport, active requests, timers, listener and the caller-owned pool.
The [pg release contract](https://node-postgres.com/apis/pool#releasing-clients) supports destroying the owned LISTEN connection.
Storage or evidence failures surface and close the owned endpoint; originals and presented cursors remain retained.

The standard recommends a 30-second heartbeat. A positive client suggestion is honored.
[Node timers](https://nodejs.org/api/timers.html#settimeoutcallback-delay-args) limit each wait to 2,147,483,647 ms.
Longer intervals use successive waits without restricting the granted interval. This adds no retention or workload cap.

## Observed checks and limits

Real isolated PostgreSQL 18.7, pg-boss 12.41.0 and Eve public tools produced the tested originals.
The real SDK 2.5 stdio client observed discovery, active, event, heartbeat, cancellation and reconnect.
Original IDs, text, times and replay cursors matched. Null bootstrap skipped existing history.
Two concurrent clients shared one local destination ID under different connections. Each received and replayed only its selected original. The second refused the first cursor. Two generated commands separately reached active and heartbeat in a managed installation. Stopping Jobber closed an active stream. After withdrawing one receiver, rebuilding and restarting, its old command refused startup while its sibling subscribed again.
Public reads retained `published` and no host acceptance after stream calls resolved.
Two real public publication transactions waited behind the native counter lock, then obtained consecutive positions.
Rollback preserved the head, and same-intent persistence reused the actual original and position.
A captured high-water query excluded a later real publication until the next interval.

These observations are local protocol/persistence evidence. They do not qualify a host UI, consumer cursor durability,
user follow-up, full installation or a model-driven scheduled journey. The
[setup reference](../skills/jobber-setup/references/mcp-events.md) retains those checks.

For N originals averaging B bytes and R stream attempts, storage is O(NB + R metadata).
With S streams and P=50 working rows, payload memory is O(SPB), plus JSON/transport buffers and process overhead.
For Q matching originals, the observed plan uses an indexed publication range and Q original-key lookups.
Worst-case work is O(log N + Q log N), plus O(QB) serialization per stream.
These local timings do not measure performance with a large backlog.
Idle query and heartbeat traffic scale with active streams and their granted interval.
Producer transport makes no model call. Host reaction and context growth have separate costs.

## OpenCode watches

[Eve 1.27’s MCP channel](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/docs/channels/mcp.mdx#L45-L56) handles conversations. For proactive updates, OpenCode can subscribe to the same [MCP Events push stream](https://modelcontextprotocol.io/extensions/events/overview) as other compatible clients. The [session authorizes its watch](https://github.com/anomalyco/opencode/blob/e78283a2217c8c7501c5b45a4687ab1781f8e8c2/packages/core/src/automation.ts#L1494-L1517). A [prompt watch can start model work](https://github.com/anomalyco/opencode/blob/e78283a2217c8c7501c5b45a4687ab1781f8e8c2/packages/core/src/automation.ts#L724-L768). The [OpenCode setup guide](../skills/jobber-setup/references/opencode-notifications.md#opencode-267-limits) describes replay and size limits from version 2.6.7 source and tests. A local SDK subscription cannot establish OpenCode UI delivery.

Following [Eve’s durable delivery guidance](https://eve.dev/docs/patterns/durable-cross-channel-notifications), Jobber keeps the original and its recipient. Older direct OpenCode sessions remain readable for history and removal. Discovery, credentials and delivery exclude those sessions. Creating an Events destination cannot grant it a previous session’s pending updates, even when their labels match.

In a local upgrade check, the public notification tool read back the same pending original after an Eve and PostgreSQL restart. A new request for the old reference remained blocked without a queue entry or publication. Two SDK clients received and replayed their own updates. This check used the [isolated Eve fixture](../tests/notifications/README.md) with the sender stopped.

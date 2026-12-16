# pg-boss delivery through eve

This fixture creates and reads a recurring schedule through an authenticated Eve channel. It restarts Eve and PostgreSQL, then checks dispatch through pg-boss and the maintained Eve extension. See [schedule controls](../pgboss-controls/README.md) and [runtime ownership](../../scheduling/RUNTIME.md) for the application provider.

## Contracts and ownership

- pg-boss 12.41.0/source `1867b043fde7cf79c5cadd24a955e3478a391b89` owns scheduling, claiming, retries and settlement. This fixture retains `exclusive`, `missed: 'once'` and separate stable definition/singleton keys. Native retry, expiration, retention, heartbeat and polling defaults are unchanged. [Scheduling](https://github.com/timgit/pg-boss/blob/1867b043fde7cf79c5cadd24a955e3478a391b89/docs/api/scheduling.md), [queue/key semantics](https://github.com/timgit/pg-boss/blob/1867b043fde7cf79c5cadd24a955e3478a391b89/docs/api/queues.md#job-states-that-hold-a-key).
- The provider partitions application/collection/namespace/name using a reversible JSON/base64url key, stores eve's opaque payload and operation ID, and implements recurring create/get only. Unsupported controls fail explicitly. This diagnostic mapping adds no custom tables, occurrence ledger or clock. Concurrent management and changed-input idempotency are not qualified. [eve provider context](https://github.com/vercel/eve/blob/9a8da11a5af975bc8fa35e19e59aa130c838a12c/packages/eve/src/public/schedules/provider-types.ts), [Node encoding](https://github.com/nodejs/node/blob/v26.14.0/doc/api/buffer.md#buffers-and-character-encodings).
- Native job ID becomes `executionId`; the definition key becomes `scheduleId`; `createdOn` supplies a truthful stable `scheduledAt` fallback. It is queue admission time, not a nominal cron deadline. [eve's native fallback](https://github.com/vercel/eve/blob/9a8da11a5af975bc8fa35e19e59aa130c838a12c/packages/eve/src/internal/nitro/routes/schedule-collection-consumer.ts#L80-L88).
- The authenticated route reads the actual claimed job, derives `finalAttempt` from `retryCount >= retryLimit`, and verifies the complete persisted delivery. The hint is trusted provider metadata outside the schedule payload. Count 0 is the initial attempt; the default retry limit 2 permits attempts 0/1/2. The predicate describes what happens **if this callback fails**, not an already committed outcome. [Claimed metadata/fencing](https://github.com/timgit/pg-boss/blob/1867b043fde7cf79c5cadd24a955e3478a391b89/src/plans.ts#L2912-L2947), [native failure predicate](https://github.com/timgit/pg-boss/blob/1867b043fde7cf79c5cadd24a955e3478a391b89/src/plans.ts#L3586-L3595), [worker settlement ordering](https://github.com/timgit/pg-boss/blob/1867b043fde7cf79c5cadd24a955e3478a391b89/src/manager.ts#L848-L914).
- eve loads its current collection/runtime, revalidates the saved creator and runs its native dispatcher. The authored callback returns synchronously with pending `waitUntil` work. Its deliberate local faults are application behavior; no provider response or database row is fabricated. [Dispatcher](https://github.com/vercel/eve/blob/9a8da11a5af975bc8fa35e19e59aa130c838a12c/packages/eve/src/channel/schedule.ts#L185-L241), [Node deferred callback](https://nodejs.org/api/timers.html#timerspromisessetimmediatevalue-options).
- On the final ordinary error, the extension awaits `occurrence.failed` and then rethrows so pg-boss can settle. Earlier ordinary errors propagate without a terminal event. An event-handler error also propagates and can replace the callback error. This matches eve's native Vercel catch pattern. Permanent rejection behavior stays unchanged. [Native consumer](https://github.com/vercel/eve/blob/9a8da11a5af975bc8fa35e19e59aa130c838a12c/packages/eve/src/internal/nitro/routes/schedule-collection-consumer.ts#L118-L140), [public retry/event contract](https://eve.dev/docs/dynamic-schedules#handle-occurrences-and-retries), [maintained patch](../../patches/README.md).

```mermaid
sequenceDiagram
  participant P as pg-boss worker
  participant E as Authenticated eve delivery
  P->>E: Native occurrence; authoritative retry metadata
  E->>E: Verify creator and saved delivery; await callback work
  Note over E: Ordinary callback rejects on last attempt
  E->>E: Await occurrence.failed
  E-->>P: Propagate error
  P->>P: Native failed settlement
```

## Running

Copy this fixture into a new private directory. Run `npm ci` there and apply the [Eve distribution patch](../../patches/distribution/eve+1.11.0.patch) with `git apply` from that directory. Use Node 26.14.0 and an existing PostgreSQL 18.7 installation.

```sh
PROBE_CASE=all \
PROBE_EVIDENCE=/absolute/new-owned-evidence-directory \
PROBE_PG_BIN=/absolute/postgresql-18.7/bin \
node run.mjs
```

`PROBE_CASE` selects authored diagnostic callbacks: `terminal`, `transient`, `event-error`, `all`, or `failures`; omission retains the original transient control. `all` creates three independent schedules before one complete restart, then observes two native recurrences per schedule. The payload's `fault` field selects test callback behavior; it never carries `finalAttempt` or controls the provider retry policy.

The runner checks transport authentication, saved creator/payload, stable retry identity and timestamps, fresh later IDs/budgets, pending-work order, awaited terminal events, handler-error propagation and actual `findJobs()` outcomes. Retained SQL is supporting diagnosis. Public callback completion, consumer return and committed queue state are separate observations; none establishes agent-session completion.

The runner closes observers/provider pools, consumers, eve process groups and owned PostgreSQL. It records process identities, native settings, memory and ports for independent cleanup verification. The observation deadline is a test deadline, not a product restriction. [Native stop](https://github.com/timgit/pg-boss/blob/1867b043fde7cf79c5cadd24a955e3478a391b89/docs/api/ops.md#stopoptions), [Node process groups](https://nodejs.org/api/child_process.html#optionsdetached).

## Observed callback failures

The unchanged package reproduced the missing terminal event: two real jobs each ran 0/1/2 and settled failed without a failure event. With the source-built extension, the consolidated journey passed in **114.842 seconds**, with six native jobs and 15 callback attempts:

| Authored callback | First occurrence | Later occurrence |
|---|---|---|
| Always fails | 0/1/2; awaited terminal event only at 2; native failed | Distinct ID, fresh 0/1/2; same event/settlement order |
| Fails once | 0/1, then completed; no terminal event | Distinct ID, attempt 0 completed |
| Failure handler also throws | 0/1/2; awaited handler rejection visibly propagates; native failed | Distinct ID and fresh budget; handler error propagates again |

All 15 attempts revalidated the saved creator and preserved the opaque payload. Pending work completed after the callback returned. Two successful dispatches recorded zero sessions.

## Limits and cost

The new metadata comparison is O(1) per attempt. Existing payload serialization remains O(P) for P bytes, with overlapping HTTP/eve JSON copies and O(C×P) live payload memory for C deliveries. Awaiting the existing event adds its actual handler work/latency. No new queue, retry mechanism, persistence layer or retention policy is introduced. This small run is not a load benchmark.

The failure event is an in-attempt notification, not a post-commit database hook or a crash/transport guarantee. A process death, timeout/heartbeat settlement, failure before loading a collection, or lost request/response can prevent notification or separate it from native settlement. Event-handler failure has no independent retry budget. Stable IDs do not imply exactly-once effects or full-session non-overlap.

These tests do not cover active-handler crash recovery, schedule controls, application startup or real agent sessions.

## Rejection and creator-lookup qualification

`PROBE_CASE=failures` uses the same public create/get, complete restart, native defaults and owned cleanup. Three saved recurring definitions yield two real occurrences each in one journey. No framework package rebuild or dependency change is required.

- **Invalid delivery:** the authenticated consumer supplies an authored namespace mismatch for a real saved job. The route still loads that unchanged job; its existing full persisted-delivery comparison returns false. The maintained Eve operation turns that verification failure into a permanent rejection and awaits the loaded collection's failure event. No dummy permanent error, fabricated provider response or database-row edit is used.
- **Creator revocation:** each diagnostic schedule has an owned local access record for its saved creator. After public creation, the runner changes the revocation case from active to inactive. The real `auth` callback reads that record and returns null. This exercises current schedule-specific creator access; it is not evidence about an external identity service.
- **Transient lookup:** the runner changes only the lookup case's owned access-file mode to 000. Node's actual read rejects with EACCES, which the callback records and rethrows unchanged. The observer restores mode 600 after seeing that real failure; native pg-boss retries the same ID. Transport authentication remains valid throughout.

Eve's pinned contract explicitly distinguishes creator denial from lookup failure: null prevents work without retry; a thrown lookup error remains retryable. Native verification occurs before creator lookup and run. References: [public auth contract](https://github.com/vercel/eve/blob/9a8da11a5af975bc8fa35e19e59aa130c838a12c/packages/eve/src/public/schedules/subscription.ts#L398-L419), [dispatcher order](https://github.com/vercel/eve/blob/9a8da11a5af975bc8fa35e19e59aa130c838a12c/packages/eve/src/channel/schedule.ts#L97-L118), [native null classification](https://github.com/vercel/eve/blob/9a8da11a5af975bc8fa35e19e59aa130c838a12c/packages/eve/src/channel/schedule.ts#L292-L327), [maintainer auth guidance](https://eve.dev/docs/dynamic-schedules#revalidate-creator-identity), and the [rebased maintained delivery wrapper](../../patches/eve-1.11.0-source.patch).

The file control is a real local storage fault, appropriate for this Mac-only isolated probe. It does not represent a provider outage response or test Windows permissions. [Node 26.14 file modes](https://nodejs.org/api/fs.html#file-modes) define mode 000 as no permission; [EACCES](https://nodejs.org/api/errors.html#common-system-errors) identifies permission-denied access. The preliminary owned-file probe confirmed that behavior on the test volume before the journey.

`verify-failures.mjs` checks public event/return ordering, no callback or pending work on permanent rejection, the actual native retry transition, stable identity/payload/creation time, later independent IDs and committed native outcomes. For rejection, pg-boss `completed` means the provider acknowledged the rejected delivery; it does **not** mean the callback or an agent task completed. A successful code callback still reports zero sessions. Read-only native rows corroborate the public events.

The local auth record adds one asynchronous file read and O(A) parse work/memory for A access-record bytes at each creator lookup; C overlapping lookups would use O(C×A) memory in addition to existing O(C×P) delivery copies. The diagnostic observer retains six jobs and records only observed state changes. Its repeated `findJobs` and event-file reads are qualification overhead, not a proposed application polling manager or performance benchmark. No retry, timeout, retention, queue or notification policy changes.

The completed `failures` journey took **138.368 seconds**, producing six native jobs and seven attempts. Both invalid-delivery and creator-revoked occurrences returned `rejected`, emitted an awaited failure event, ran no callback/pending work, and were natively acknowledged as `completed` at retry count 0. The real EACCES lookup entered native `retry`, then the same ID completed at count 1 after access restoration; its later recurrence completed at count 0. There were two successful code callbacks, both with zero sessions. Independent verification found all 22 recorded PIDs, both listeners and PostgreSQL sockets absent, with zero cleanup errors; all 3,118 Eve and 112 pg-boss package files still matched the retained artifacts. Native defaults were unchanged.

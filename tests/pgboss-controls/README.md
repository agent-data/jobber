# Public Eve schedule-control qualification

This fixture exercises the reusable provider in `../../scheduling/pgboss.mjs`, through authenticated Eve `invokeTool` → public `schedules(collection)` → isolated real PostgreSQL and native pg-boss workers. No provider responses or database rows are fabricated. The code callbacks start no agent sessions.

See [provider contracts](../../scheduling/README.md). Versions: Node 26.14.0, PostgreSQL 18.7, Eve 1.27.0 with the maintained patch, pg-boss 12.41.0 and pg 8.23.1. Declare `pg` directly because the fixture constructs its transaction pool; the already locked/installed version is unchanged. [npm dependencies](https://docs.npmjs.com/cli/v11/configuring-npm/package-json#dependencies).

From a private checkout root, run `npm ci` for Jobber, then `npm ci --prefix tests/pgboss-controls` for the fixture. Apply its patch with `git apply --directory=tests/pgboss-controls patches/distribution/eve+1.27.0.patch`. Keep the package name intact because Eve uses it to derive the schedule namespace. Choose a new private evidence directory for every run.

```sh
PROBE_CONTROLS_SLICE=pause \
PROBE_EVIDENCE=/absolute/new-owned-evidence-directory \
PROBE_PG_BIN=/absolute/postgresql-18.7/bin \
node tests/pgboss-controls/run.mjs
```

The replay check repeats a captured create operation through the exported provider. Separate public tool calls allocate new operation IDs.

| Slice | Public behavior |
| --- | --- |
| `pause` (default) | Two independent recurring create/get/list; real pending automatic work; disable; full PostgreSQL/Eve stop across due time; restart while inactive and other recurrence runs; separate manual invocation while inactive; enable and new automatic delivery. |
| `timing` | Timing-only update retains identity/state/creator/payload; actual rescheduled delivery; interrupted-update failure with atomic rollback; deletion absent after restart. |
| `replay` | Replay the exact context/input captured from a successful public create through exported ScheduleProvider.create; same provider result, one definition/native schedule/receipt, then ordinary public get/list. No actual runtime retry is claimed. |
| `jitter` | Supplied jitter rejects create and active/inactive updates; direct schedules error is recorded/rethrown, generic invokeTool failure remains; public/native definitions and receipt counts stay unchanged. |
| `review-fixes` | Native retention removes a paused job; public enable admits one callback with original intended time; repeated enable does not duplicate. Unattempted active/inactive edits retain their ID; a real attempted retry remains an immutable cancelled snapshot and edited work delivers with a distinct ID. |
| `resume-retention`, `retry-edit` | Run the two parts of `review-fixes` independently. |
| `single-controls` | Active and inactive future timing edits retain automatic ID/payload; full restart, enable before due, and automatic firing. Separate paused-overdue native resume is code-only evidence for the explicit resume policy; no real-agent reassessment is claimed. |
| `single` | Future Asia/Tokyo local time → explicit instant; separate manual run retains original job/due/payload; original automatic delivery and retry-stable intended timestamp; real verification→awaited-auth→disable→callback ordering. Active after firing is enabled configuration; real-agent current-context reassessment remains separate. |

For interruption, a diagnostic client locks the actual native schedule row. The normal public update changes the provider row, then blocks at its native upsert in the same transaction. [`pg_stat_activity`](https://www.postgresql.org/docs/18/monitoring-stats.html#MONITORING-PG-STAT-ACTIVITY-VIEW) uses the provider’s [application name](https://node-postgres.com/apis/client) to identify the exact owned waiting connection; `pg_terminate_backend(pid,5000)` terminates it. Public get and native reads then show the original definitions, and no success receipt survives. The caller receives failure. The observer rolls back its own lock. No production fault hook is present. [Row locks](https://www.postgresql.org/docs/18/explicit-locking.html#LOCKING-ROWS), [termination](https://www.postgresql.org/docs/18/functions-admin.html#FUNCTIONS-ADMIN-SIGNAL), [transaction termination](https://www.postgresql.org/docs/18/protocol-flow.html#PROTOCOL-FLOW-TERMINATION).

`auth-wait` selects an authored three-second creator-lookup wait after Eve's real verifier. The public disable completes during that await; the callback runs afterward. This observes the documented ordering, without simulating an external identity response or promising callback/session cancellation. [Eve order](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/channel/schedule.ts#L86-L183), [Node timers](https://nodejs.org/api/timers.html#timerspromisessettimeoutdelay-value-options).

The runner retains public outcomes, native IDs/states, callbacks, logs and PostgreSQL data. Later attempts snapshot fixture/provider source before build. Native settings, process RSS, connections, database/WAL positions, event volume and elapsed time are representative observations including diagnostic overhead; they are not a production memory/throughput benchmark. Observation deadlines constrain tests, not user work. The runner closes observers, workers, provider pools, Eve process groups and owned PostgreSQL, then verifies listener closure. Failed attempts remain retained.

For callback failures, retries and creator denial, see [the delivery tests](../pgboss-delivery/README.md).

`one-shot-retry` is an authored callback that fails the first attempt for each real occurrence ID. It exercises native retry without changing retry defaults or fabricating a response. The one-shot due instant stays in provider-owned job metadata, while native `startAfter` advances. The public callback assertion covers both attempts and the original ID; see the owning module’s intended-time contract.

The review-fix retention slice sets only its authored native job to `deleteAfterSeconds:1` and the diagnostic inspector to `maintenanceIntervalSeconds:1`, then invokes native `supervise` until the real row is absent. The retry-edit slice uses native per-job `retryDelay:30` after a real callback fault. These test-only settings are retained in inputs/results; no provider default, private engine row or system timestamp is altered.

The Eve 1.27 upgrade reran the focused `timing` slice, including real interrupted-update rollback, automatic callback and complete database/runtime restart. Other historical slice claims above retain their original version scope.

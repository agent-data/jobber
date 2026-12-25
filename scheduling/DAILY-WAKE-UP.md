# Default wake-up initialization

Normal startup establishes the default after authenticated Eve and schedule-route readiness, before starting the existing worker. The first-create default `0 */4 * * *` uses 00:00, 04:00, 08:00, 12:00, 16:00 and 20:00 in the configured IANA timezone. The first occurrence uses the next matching local time. It does not depend on a conversation or search intent.

`scripts/settings.mjs` takes the host's configured zone as its initial setup value. `scheduling.timezone` or `JOBBER_TIMEZONE` overrides that value. An unavailable zone requires configuration, not a UTC substitution. Existing native schedule edits remain authoritative after initialization.

```mermaid
flowchart LR
  A[Normal start] --> B[Authenticated schedule route]
  B --> C[Native invokeTool: daily_wake_up]
  C --> D[Eve schedules client]
  D --> E[Existing PostgreSQL provider]
  E --> F[Default reference + definition + pg-boss recurrence]
```

## Supported boundaries

Eve 1.27.0 at `bd0675e1ea9dce68eddf63a6c2763963d7da9b9c` supports [direct tool invocation from a custom route](https://eve.dev/docs/channels/custom#describe-the-agent-and-run-tools-directly). It supplies authenticated context without a model, turn, or workflow run. The public [schedules client](https://eve.dev/docs/dynamic-schedules#use-the-authenticated-client) still validates payload and timing and authorizes scope. The launcher uses the existing `jobber-local` HTTP Basic identity. No private Eve context, new scheduler, or framework patch is introduced.

The startup POST alone marks its authenticated direct call as eligible for `initialize`. The local Basic identity also serves ordinary conversations and MCP, so the identity alone is insufficient. The read-only GET with no name resolves `heartbeat` by purpose. A named GET reads the saved task. After an unqualified miss it checks the exact registered fixed definition.

The heartbeat task text is a single Markdown asset imported with Eve's documented [`?raw` loader](https://eve.dev/docs/reference/typescript-api#asset-imports). A bare Markdown import would be a data URL. The saved task has no preference profile, model selection, or transcript. The existing scheduled callback retains its separate session and delivery behavior. Changing a later application build does not rewrite the saved task payload.

## Owner access

Jobber gives trusted conversations one list of recurring and one-time tasks. [Eve checks the scope on every operation](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/schedules/runtime/collection-client.ts#L121-L197). The caller comes from channel authentication. The shared key gives access to schedules only. [Session membership](https://eve.dev/docs/channels/eve#session-access), approvals and notification destinations remain independent.

The policy recognizes the local [Basic owner](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/channel/auth/http-basic.ts#L37-L48), [Linq sender](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/channels/linq/linqChannel.ts#L270-L281), [Telegram sender with direct or group issuer](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/channels/telegram/defaults.ts#L63-L100) and [development identity](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/channel/auth/definitions.ts#L756-L789). Channel admission must happen first. Telegram supplies [numeric user IDs](https://core.telegram.org/bots/api#user) and [signed chat IDs](https://core.telegram.org/bots/api#chat). Other extensions keep [Eve's default per-principal scope](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/schedules/scope.ts#L5-L10). Adding a sender projection to shared management also requires deciding how its assignments will be authorized.

`daily_wake_up` with `operation: "heartbeat"` reports the original heartbeat's management metadata. For the task and notification setting, use `operation: "get"` and the full returned name. [Eve's generated tools](https://eve.dev/docs/dynamic-schedules#expose-management-tools) ask for changes and keep the [requester-only approval check](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/approval/requester-only.ts#L20-L35). A trusted code call uses the same scope without a model approval.

[Timing-only edits](https://eve.dev/docs/dynamic-schedules#update-and-control-schedules) keep the original creator. Replacing the whole payload, even to change just the destination, assigns it to the editor. Manual invocation requests an extra run under the saved creator even while paused. The [per-attempt checks](RUNTIME.md#session-admission-boundary) apply to the claimed assignment. An edit may already have assigned future runs to someone else.

[Conversational instructions](../agent/skills/maintain-search/SKILL.md) require a fresh read of the same name and ID **after** the call settles because [other reads may run during approval](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/docs/human-in-the-loop.md#L33-L49). Status compares this live identity to the launch identity and omits startup timing when offline. Any failed, mismatched or hidden read leaves the outcome unverified.

## Existing schedules on upgrade

The shared storage key is the original owner's [serialized Eve 1.11 scope](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/packages/eve/src/context/principal-scope.ts#L19-L31). [Eve derives the namespace](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/schedules/runtime/dispatch-occurrence.ts#L80-L123) from the application, collection and scope. This keeps existing local records and deletion evidence in place without substituting the owner for the caller.

Stop the previous build first. During the authenticated startup read, the provider checks for a heartbeat purpose outside that namespace. The original preview initialized the heartbeat only under the Basic owner. A different ownership record blocks initialization until the installation can be verified. A matching label alone never establishes ownership.

The provider checks other definitions in this application and collection against their [original creator and scope](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/schedules/runtime/payload.ts#L4-L29). It [locks the candidate rows](https://www.postgresql.org/docs/18/sql-select.html#SQL-FOR-UPDATE-SHARE) and moves recognized tasks together in a [single transaction](https://node-postgres.com/features/transactions). A [bound array of IDs](https://node-postgres.com/features/queries) limits the [update](https://www.postgresql.org/docs/18/sql-update.html) to the two namespace fields. Task IDs, names, timestamps, states, payloads, recurrence keys and operation receipts survive. An error rolls back the transfer. Other authenticated accounts' tasks stay private.

A [nullable column](https://www.postgresql.org/docs/18/ddl-alter.html#DDL-ALTER-ADDING-A-COLUMN) records the prior namespace on each moved task. Native jobs and recurrences may still carry that key. Only the same application, collection, name and ID can use it. The host supplies the current namespace for [Eve's callback controls](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/schedules/runtime/dispatch-occurrence.ts#L30-L65) and independently checks the active job again before authorization. This costs an extra indexed definition read per handoff and avoids rewriting queued work. Recheck compatibility before changing Eve, the provider key or the application name.

## Durable ownership and state

The `daily-wake-up` purpose, native name, tool/route identifiers and `dailyWakeUp` receipt key remain compatibility identifiers. Changing the first-create cadence does not migrate an existing saved schedule. Existing daily timing, user edits, pauses and removal remain authoritative.

Eve's [pinned collection client](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/schedules/runtime/collection-client.ts) generates a unique management name and operation ID for every public create. A display name and `invokeTool` key are not creation idempotency. A reference saved only after the response could lose ownership when creation commits but its response is lost.

The documented [provider boundary](https://eve.dev/docs/dynamic-schedules#create-a-provider-for-your-use-case) owns definition storage. The application adds one small `schedule_defaults` reference per existing application/collection/namespace and default purpose. Its original native creation projection commits in the same transaction as the definition and pg-boss recurrence. This follows [atomic request identity and mutation](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/) and the existing [single-client transaction](https://node-postgres.com/features/transactions). PostgreSQL 18 [unique-key arbitration](https://www.postgresql.org/docs/18/sql-insert.html#SQL-ON-CONFLICT) handles concurrent first initialization. Eve operation IDs remain unchanged.

Only the initializer's authored call enters a [Node AsyncLocalStorage.run](https://nodejs.org/api/async_context.html#asynclocalstoragerunstore-callback-args) scope around its public creation. The marker is application control flow, not request input or authority. The provider receives its actual identity/scope from Eve. Ordinary creates retain their original behavior, including several schedules sharing a display label. There is no process-global flag or default marker in model-authored payloads.

| Saved reference and native record | Initialization result |
| --- | --- |
| No reference | Create once through the authenticated client |
| Reference and active/edited record | Read the same native identity and current timing |
| Reference and inactive/completed record | Preserve current state |
| No live match or identity mismatch | Return `unverified` and preserve the reference |
| Matching successful deletion recorded and no live record | Return `removed` with the original ID |

A nullable `removed_at` records deletion evidence on the existing purpose row. Provider startup uses [PostgreSQL 18 ADD COLUMN IF NOT EXISTS](https://www.postgresql.org/docs/18/sql-altertable.html#SQL-ALTERTABLE-DESC-ADD-COLUMN) before the worker starts. This takes a schema lock and [leaves older records null](https://www.postgresql.org/docs/18/ddl-alter.html#DDL-ALTER-ADDING-A-COLUMN). An older missing task has no proven deletion. Only an exact successful delete [updates the matching row](https://www.postgresql.org/docs/18/sql-update.html) by scoped purpose and the [JSON name and ID](https://www.postgresql.org/docs/18/functions-json.html#FUNCTIONS-JSON-OP-TABLE) in the same transaction. [Eve's nullable lookup](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/schedules/runtime/collection-client.ts#L314-L362) alone cannot separate absence from inaccessible scope.

The retained reference is intentionally independent of deletion. It contains only the original management projection, not credentials or task content. It is not a current-state cache: every result performs the public exact-name read. The deleted identity cannot be mistaken for an uninitialized installation. A user may still create another ordinary schedule through native controls.

Native [update/control semantics](https://eve.dev/docs/dynamic-schedules#update-and-control-schedules) remain unchanged: these operations affect future callbacks, not work already running. Creation and its ownership reference either commit together or roll back. Native errors propagate. Startup reports an initialization error through its existing incomplete-runtime lifecycle, retaining the owned service receipt for cleanup.

## Timing, status and cost

Eve accepts [five-field cron expressions](https://eve.dev/docs/dynamic-schedules#set-timing). pg-boss 12.41.0 owns [calendar timing and daylight-saving behavior](https://pgboss.io/api/scheduling). The configured [missed: once](https://pgboss.io/api/scheduling#catch-up-after-an-outage) coalesces missed starts. Clock checks, queueing and delivery can add latency. The native New York preview for March 8 and November 1, 2026 retains all six local slots. Midnight to 04:00 spans three and five elapsed hours respectively. [Clock-change behavior can differ from a preview](https://github.com/timgit/pg-boss/blob/1867b043fde7cf79c5cadd24a955e3478a391b89/test/scheduleSlotTest.ts#L366-L405).

Status reads actual saved timing/state. For an active recurrence, pg-boss 12.41.0 [`previewSchedule`](https://pgboss.io/api/scheduling#previewschedulecron-options) computes the next instant from an explicit observation time and saved timezone. Construction starts no database connection or timer. An active one-time schedule reports its native local `at` and timezone separately. Inactive, completed and removed schedules report no next run. A preview is not evidence that the clock fired.

Setup uses the native [Intl resolved timezone](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/DateTimeFormat/resolvedOptions). This is the computer's configuration, not inferred user location. Invalid explicit values fail through native Intl validation. New or missing settings do not rewrite existing recurrence timing.

The startup inventory scales with the installation's definitions. It retrieves [creator and scope fields](https://www.postgresql.org/docs/18/functions-json.html#FUNCTIONS-JSON-OP-TABLE) for other namespaces without fetching full tasks, scanning historical operations or loading the queue. Only startup passes the migration policy. Ordinary purpose reads and exact lookups remain indexed. The [task inspector](NOTIFICATION-POLICY.md#default-preservation-and-exact-inspection) fetches only the selected content. Concurrent first initializations can wait on the same unique reference.

No model cost occurs during initialization. Scheduled sessions retain their existing model/memory/search costs. Four-hour timing creates six nominal opportunities on an ordinary day. If per-run work stays unchanged, session volume and retained jobs can grow proportionally. Measure actual usage in a live run.

## Focused checks and limits

`tests/daily-wake-up-settings.test.mjs` exercises native setup/settings precedence with real process timezone inputs. `node tests/daily-wake-up.mjs EVIDENCE_DIRECTORY` requires existing `PG0_EXECUTABLE` and `PG0_INSTALLATION_DIR`. It copies the application into owned storage, builds normally, and exercises authenticated product routes and public schedule controls against real Eve/PostgreSQL. The local test generates separate [random passwords](https://nodejs.org/api/crypto.html#cryptorandombytessize-callback) for its two identities on each run. By default it starts no worker or agent session. With `TASK_CHECK_SESSION=1`, the isolated copy omits memory and cancels independent sessions before inference. These checks dispatch manually unless you select the [automatic worker check](RUNTIME.md#check-automatic-work-after-a-disconnect). It retains build logs, observed records and cleanup evidence. The fixture's extra control tool exists only in that copied application.

The focused boundary covers creation/readback, repeated and concurrent initialization, same-label ordinary creation, edits/disable/deletion, restart preservation, and exact persisted prompt bytes. Native next-run previews and settings tests support timing assertions. The check compares [getSchedule by queue and ID](https://pgboss.io/api/scheduling#getschedulename-key) with the saved timing. It verifies a paused timing edit, absence of recurrence, unchanged creator and payload on resume, and persistence after another setup and restart. Normal Jobber start/status/stop with real Hindsight and a ready worker is a separate lifecycle observation. Model context review, search, quiet completion and visible notification require a live session. None is established by these code-only checks.

Set `TASK_CHECK_LINQ_MESSAGE` to a private JSON file containing one genuine inbound [Linq message](https://docs.linqapp.com/channel/imessage/api/resources/chats/subresources/messages/methods/list/). The copied fixture parses it offline with Eve's bundled adapter and authenticates the actor through a test-only route. The manual check with `TASK_CHECK_SESSION=1` also confirms that the phone creator can read the new session while the local principal gets a 404. `TASK_CHECK_ORIGINAL` adds a retained local receiver to test delivery-only replacement. The fixture never contacts a receiver. Protect its evidence directory, which can include private sender and task details.

For an upgrade check, also set `TASK_CHECK_UPGRADE_FROM` to a clean copy of [the original preview](https://github.com/agent-data/jobber/tree/94fe2f6ba1f93b911fedacc6fd44d395c726a1e7) with the same dependencies. The fixture uses both builds' public controls on one disposable database. An observed upgrade preserved a paused hourly heartbeat, a phone-created recurrence and a one-shot, plus an unrelated account's separate task. A manual occurrence queued before the upgrade entered an Eve session under its original creator. This check omits live authentication, conversational approvals, automatic wake-up, inference and messaging.

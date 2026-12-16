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

Eve 1.11.0 at `4086132dfefa40f8dab5657af7ccd7f6f6015f8d` supports [direct tool invocation from a custom route](https://eve.dev/docs/channels/custom#describe-the-agent-and-run-tools-directly). It supplies authenticated context without a model, turn, or workflow run. The public [schedules client](https://eve.dev/docs/dynamic-schedules#use-the-authenticated-client) still validates payload and timing and authorizes scope. The launcher uses the existing `jobber-local` HTTP Basic identity. No private Eve context, new scheduler, or framework patch is introduced.

The startup POST alone marks its authenticated direct call as eligible for `initialize`. The local Basic identity also serves ordinary conversations and MCP, so the identity alone is insufficient. The read-only GET with no name resolves `heartbeat` by purpose. The named GET retains the caller's private `get` operation and authored-source fallback.

The heartbeat task text is a single Markdown asset imported with Eve's documented [`?raw` loader](https://eve.dev/docs/reference/typescript-api#asset-imports). A bare Markdown import would be a data URL. The saved task has no preference profile, model selection, or transcript. The existing scheduled callback retains its separate session and delivery behavior. Changing a later application build does not rewrite the saved task payload.

## Owner access

An ordinary local conversation or a [currently enrolled direct sender](../docs/linq.md) can ask for `daily_wake_up({operation:"heartbeat"})`. The result includes management metadata only. A fixed loopback GET authenticates to the running Eve port using the existing local credential, disables redirects and accepts no target. Its owner invocation reads the installation's scoped receipt and exact current schedule. It returns the [public principal scope](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/packages/eve/src/schedules/scope.ts#L1-L10) privately. Neither the conversational result nor launcher status exposes that value. Both clients [reject redirects before following them](https://developer.mozilla.org/en-US/docs/Web/API/Response/redirected#disallowing_redirects). The launcher can initialize and removes the scope from diagnostics. The delegated reader accepts only GET and requires a scope before authorizing any operation.

This extra local request keeps the original caller intact. [Eve 1.11 scope context](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/packages/eve/src/schedules/subscription.ts#L29-L58) lacks the provider's application key and stored namespace. [Eve derives that namespace](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/packages/eve/src/schedules/runtime/dispatch-occurrence.ts#L75-L118) from a scope. Copying its hash or allowing a general owner list would couple the application to internals or expose unrelated tasks.

For an enrolled, unscheduled caller, [scope checks on each operation](https://eve.dev/docs/dynamic-schedules#use-the-authenticated-client) allow get, disable, enable, update and delete only on the original live name and ID. Eve generates a new UUID suffix on every create, so deleting and recreating the same label cannot redirect an approved operation. An intervening delete makes the provider's exact read or locked write miss. Lists, creation, manual runs and the content inspector stay personal. A [request-local marker](https://nodejs.org/api/async_context.html#asynclocalstoragerunstore-callback-args) keeps the inspector's underlying get private before its additional payload lookup. [Timing-only edits](https://eve.dev/docs/dynamic-schedules#update-and-control-schedules) skip payload preparation. A supplemental grant rejects payload replacements during preparation, including mixed changes, to preserve creator, instructions and notification settings.

[Native generated controls](https://eve.dev/docs/dynamic-schedules#expose-management-tools) require human approval for changes. A [response policy](https://eve.dev/docs/human-in-the-loop#authorizing-approval-responses) keeps requester matching and verifies both Linq principals against current enrollment. Scope runs again at execution, independently of the creator check at occurrence dispatch. This applies [per-request authorization](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html#validate-the-permissions-on-every-request) without a global identity merge. A direct client check can qualify storage and scope only. Eve's out-of-turn route cannot invoke the generated conversation layer.

[Conversational instructions](../agent/skills/maintain-search/SKILL.md) require a separate owner read **after** the call settles because [other reads may run during approval](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/docs/human-in-the-loop.md#L33-L49). Status compares this live identity to the launch identity and omits startup timing when offline. Any failed, mismatched or hidden read leaves the outcome unverified.

## Durable ownership and state

The `daily-wake-up` purpose, native name, tool/route identifiers and `dailyWakeUp` receipt key remain compatibility identifiers. Changing the first-create cadence does not migrate an existing saved schedule. Existing daily timing, user edits, pauses and removal remain authoritative.

Eve's [pinned collection client](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/packages/eve/src/schedules/runtime/collection-client.ts) generates a unique management name and operation ID for every public create. A display name and `invokeTool` key are not creation idempotency. A reference saved only after the response could lose ownership when creation commits but its response is lost.

The documented [provider boundary](https://eve.dev/docs/dynamic-schedules#create-a-provider-for-your-use-case) owns definition storage. The application adds one small `schedule_defaults` reference per existing application/collection/namespace and default purpose. Its original native creation projection commits in the same transaction as the definition and pg-boss recurrence. This follows [atomic request identity and mutation](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/) and the existing [single-client transaction](https://node-postgres.com/features/transactions). PostgreSQL 18 [unique-key arbitration](https://www.postgresql.org/docs/18/sql-insert.html#SQL-ON-CONFLICT) handles concurrent first initialization. Eve operation IDs remain unchanged.

Only the initializer's authored call enters a [Node AsyncLocalStorage.run](https://nodejs.org/api/async_context.html#asynclocalstoragerunstore-callback-args) scope around its public creation. The marker is application control flow, not request input or authority. The provider receives its actual identity/scope from Eve. Ordinary creates retain their original behavior, including several schedules sharing a display label. There is no process-global flag or default marker in model-authored payloads.

| Saved reference and native record | Initialization result |
| --- | --- |
| No reference | Create once through the authenticated client |
| Reference and active/edited record | Read the same native identity and current timing |
| Reference and inactive/completed record | Preserve current state |
| No live match or identity mismatch | Return `unverified` and preserve the reference |
| Matching successful deletion recorded and no live record | Return `removed` with the original ID |

A nullable `removed_at` records deletion evidence on the existing purpose row. Provider startup uses [PostgreSQL 18 ADD COLUMN IF NOT EXISTS](https://www.postgresql.org/docs/18/sql-altertable.html#SQL-ALTERTABLE-DESC-ADD-COLUMN) before the worker starts. This takes a schema lock and [leaves older records null](https://www.postgresql.org/docs/18/ddl-alter.html#DDL-ALTER-ADDING-A-COLUMN). An older missing task has no proven deletion. Only an exact successful delete [updates the matching row](https://www.postgresql.org/docs/18/sql-update.html) by scoped purpose and the [JSON name and ID](https://www.postgresql.org/docs/18/functions-json.html#FUNCTIONS-JSON-OP-TABLE) in the same transaction. [Eve's nullable lookup](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/packages/eve/src/schedules/runtime/collection-client.ts#L275-L309) alone cannot separate absence from inaccessible scope.

The retained reference is intentionally independent of deletion. It contains only the original management projection, not credentials or task content. It is not a current-state cache: every result performs the public exact-name read. The deleted identity cannot be mistaken for an uninitialized installation. A user may still create another ordinary schedule through native controls.

Native [update/control semantics](https://eve.dev/docs/dynamic-schedules#update-and-control-schedules) remain unchanged: these operations affect future callbacks, not work already running. Creation and its ownership reference either commit together or roll back. Native errors propagate. Startup reports an initialization error through its existing incomplete-runtime lifecycle, retaining the owned service receipt for cleanup.

## Timing, status and cost

Eve accepts [five-field cron expressions](https://eve.dev/docs/dynamic-schedules#set-timing). pg-boss 12.41.0 owns [calendar timing and daylight-saving behavior](https://pgboss.io/api/scheduling). The configured [missed: once](https://pgboss.io/api/scheduling#catch-up-after-an-outage) coalesces missed starts. Clock checks, queueing and delivery can add latency. The native New York preview for March 8 and November 1, 2026 retains all six local slots. Midnight to 04:00 spans three and five elapsed hours respectively. [Clock-change behavior can differ from a preview](https://github.com/timgit/pg-boss/blob/1867b043fde7cf79c5cadd24a955e3478a391b89/test/scheduleSlotTest.ts#L366-L405).

Status reads actual saved timing/state. For an active recurrence, pg-boss 12.41.0 [`previewSchedule`](https://pgboss.io/api/scheduling#previewschedulecron-options) computes the next instant from an explicit observation time and saved timezone. Construction starts no database connection or timer. An active one-time schedule reports its native local `at` and timezone separately. Inactive, completed and removed schedules report no next run. A preview is not evidence that the clock fired.

Setup uses the native [Intl resolved timezone](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/DateTimeFormat/resolvedOptions). This is the computer's configuration, not inferred user location. Invalid explicit values fail through native Intl validation. New or missing settings do not rewrite existing recurrence timing.

Initialization uses indexed reference and exact-name reads, not a scan of schedule/history records. For S schedules and P task bytes, work is O(log S + P), with a constant number of database round trips. Concurrent first initializations can wait on the same unique reference. The alias adds O(1) state per default; existing receipts and jobs retain their own growth. Existing ownership is read under the authorized native provider context before calling create, so repeated initialization does not prepare or serialize a replacement payload. Only first initialization writes the default. See [task notification policy](NOTIFICATION-POLICY.md) for the scoped read, editable guidance and exact task inspection.

No model cost occurs during initialization. Scheduled sessions retain their existing model/memory/search costs. Four-hour timing creates six nominal opportunities on an ordinary day. If per-run work stays unchanged, session volume and retained jobs can grow proportionally. Measure actual usage in a live run.

## Focused checks and limits

`tests/daily-wake-up-settings.test.mjs` exercises native setup/settings precedence with real process timezone inputs. `node tests/daily-wake-up.mjs EVIDENCE_DIRECTORY` requires existing `PG0_EXECUTABLE` and `PG0_INSTALLATION_DIR`. It copies the application into owned storage, builds normally, and exercises authenticated product routes and public schedule controls against real Eve/PostgreSQL. The local test generates separate [random passwords](https://nodejs.org/api/crypto.html#cryptorandombytessize-callback) for its two identities on each run. By default it starts no worker or agent session. With `TASK_CHECK_SESSION=1`, the isolated copy omits memory, manually dispatches one disposable occurrence and cancels the independent session before inference. It retains build logs, observed records and cleanup evidence. The fixture's extra control tool exists only in that copied application.

The focused boundary covers creation/readback, repeated and concurrent initialization, same-label ordinary creation, edits/disable/deletion, restart preservation, and exact persisted prompt bytes. Native next-run previews and settings tests support timing assertions. The check compares [getSchedule by queue and ID](https://pgboss.io/api/scheduling#getschedulename-key) with the saved timing. It verifies a paused timing edit, absence of recurrence, unchanged creator and payload on resume, and persistence after another setup and restart. Normal Jobber start/status/stop with real Hindsight and a ready worker is a separate lifecycle observation. Model context review, search, quiet completion and visible notification require a live session. None is established by these code-only checks.

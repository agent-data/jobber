# Established destinations and retained routing

Jobber uses Eve 1.27.0, pg-boss 12.41.0 and PostgreSQL 18. The normal public tools are
`list_notification_destinations`, `notify_user` and `get_notification`. Discovery
reads [paired Telegram chats](../docs/telegram.md), authorized Linq conversations, [interactive terminal sessions](../docs/terminal.md)
and every explicitly configured host from local state. It makes no provider query.
Reachability stays unknown. No model-visible tool can enroll an address.

## Connections and receivers

The wizard and JSON review share the [same connection choices](../docs/channels.md#choose-connections).
A named account keeps its owner-selected ID across edits. This follows
[OpenClaw's account pattern](https://docs.openclaw.ai/cli/channels#second-accounts).
[Eve's channel files](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/docs/channels/index.mdx#where-channels-live)
define routes independently of account selection. Review does not run installers.

Each entry of `notifications.destinations` identifies an exact host receiver.
An optional `connectionId` scopes its identity when different accounts share local
identifiers. Keep this ID stable when repairing credentials. Omit it on existing
unscoped receivers to retain their references. Old `notifications.destination` remains
a distinct explicit choice. Setup preserves its reference in `notifications.legacyRef`
for old task-only payloads, including after removal. With no historical selection,
adding a receiver cannot create a default. Withdrawing an assistant's receiver is
independent of removing a client registration.

Discovery keeps `connection_id` where supplied. Direct [OpenClaw](OPENCLAW.md) and [Hermes](HERMES.md) entries expose the known channel or platform and optional topic. Use setup references to tell similar recipients apart. Assistant actions have a separate kind, public `action_ref` label and normalized local URL in their private identity. The host controls any output chat. The [action setup procedure](../skills/jobber-setup/references/notifications.md#local-assistant-actions) keeps credentials out of that identity. [MCP Events](EVENTS.md) subscriptions use their own selected conversation. Neither ordinary caller registration nor a single available choice identifies the requesting chat.

Setup merges edits under the settings lock. Start refuses an outdated connection
snapshot. Eve and the worker receive the same list of authorized receivers. The
worker gets the union of sender inputs, then limits each subprocess to its adapter's
[environment](https://nodejs.org/api/child_process.html#child_processspawncommand-args-options).
An unavailable optional receiver can leave the scheduler running. See
[graceful degradation](https://docs.aws.amazon.com/wellarchitected/latest/reliability-pillar/rel_mitigate_interaction_failure_graceful_degradation.html).
Compare [the active connections](../docs/channels.md#check-each-connection) with the choices in setup. A successful build or healthy scheduler does
not verify host delivery.

One background worker handles all ordinary destinations. Claude keeps a queue
per exact reference. Events replay checks the cursor's connection and filters the
existing [joined rows](https://www.postgresql.org/docs/18/queries-table-expressions.html#QUERIES-WHERE)
by original reference as well as local destination ID. Earlier cursors with no
connection ID remain valid only for an unscoped receiver.

## Authority and observation

The built Linq connection identifies the line and chosen direct chat or a pending choice. Each observation belongs to the exact sender, line and chat. The deterministic reference keeps the same JSON tuple and [SHA-256 digest](https://nodejs.org/api/crypto.html#cryptocreatehashalgorithm-options) across upgrades and changes to a local label. The assigned number ID is checked separately. A reference identifies a destination. It grants no access.

Jobber freezes the active connections in the same launch receipt for Eve and the worker. Pending edits cannot grant the running instance access. Listing, selection and dispatch require a matching binding under current authority. Removing a connection hides that destination and blocks dispatch without deleting evidence or redirecting older updates. A legacy installation with just the sender and line uses the exact configured chat or a unique existing binding.

Setting `updates: false` on the Linq connection keeps [Eve's native replies](https://eve.dev/docs/channels/linq#filter-messages) and line checks. It excludes that line from [current authorization](https://eve.dev/docs/dynamic-schedules#prepare-payloads-and-destinations) for observations, discovery, selection, legacy queue adoption and sends, including retries. Jobber omits that line’s sender credential from the worker. A separate active line can still use the same account token. Withdrawing updates does not revoke the token. Historical settings still narrow the same chat on restoration. The [local checks](../tests/linq-config.test.mjs) exercise legacy settings without a provider or a stored binding.

The [awaited Eve 1.27 hook](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/channels/linq/linqChannel.ts#L291-L317) keeps [native sender identity](https://github.com/linq-team/linq-chat-sdk/blob/c617693d1f2997f8760116feff1a6885e6e65a44/packages/adapter-linq/src/message-parser.ts#L30-L68). Only a matching direct message from that sender can update binding evidence. The hook records observation time, provider message ID and available protocol before Eve admits the turn. It stores no body. Initial evidence survives later observations. Explicit tool discovery avoids a database read before every model call and accounts for changing authority across turns. See [Eve capability lifetime](https://eve.dev/docs/guides/dynamic-capabilities).

## Trusted setup

[Linq setup](../docs/linq.md) reuses an [existing conversation reference](https://learn.microsoft.com/en-us/microsoftteams/platform/bots/how-to/conversations/send-proactive-messages#get-the-conversation-id). After initializing storage and before starting the scheduler, Jobber imports the selected chat and resolves it back to the exact sender, line and chat. A `selected_chat` observation reflects the selection time without inventing a message ID. Earlier `verified_setup` evidence is preserved.

For a pending choice, the first matching signed direct text triggers a filtered participant lookup. Reconciled history cannot claim a pending selection. In PostgreSQL 18 a [unique index](https://www.postgresql.org/docs/18/indexes-unique.html) on the nullable selection ID prevents competing chats from winning the same choice. [Upserts](https://www.postgresql.org/docs/18/sql-insert.html#SQL-ON-CONFLICT) by destination reference make repeated observations of that chat safe. Subsequent turns look up this saved match locally by selection ID. An optional lookup failure leaves ordinary conversation available without private follow-up context.

The optional `npm run setup:linq-destination -- --proof /absolute/private/proof.json` command imports an existing verified enrollment record for a ready runtime. Guided setup does not require this command. The [importer](../scripts/setup-linq-destination.mjs) uses the running configuration and the [same binding checks](../scripts/linq-enrollment.mjs). Use only actual verified evidence. Keep this file private. Missing or invalid proof blocks the import.

## Custody and selection

`persistNotification({message, findings, origin, destinationRef?, blocker?, prepareRouting?})`
is the internal application seam. `prepareRouting` is an optional asynchronous function
returning `{destinationRef?, blocker?:{code,message}}`. It runs only after immutable
original custody commits, and never on a same-turn repeat. Task/preference owners may
read current policy there, return a named blocker, or enforce their task's fixed
reference. The public tool accepts only authored text, findings and optional
`destination_ref`, never an arbitrary destination object or policy override.

1. Commit original identity, content, time, origin, requested ref and call identity as
   `routing.state=unresolved`, `delivery=blocked`, with no destination/job/publication.
2. Resolve policy and established reference. Missing/invalid selection or a returned
   blocker remains readable as `custody=persisted` and retained-but-unsent. An exception
   retains its actionable message. An interrupted process remains `routing_incomplete`.
3. Under the original's row lock, commit concrete destination, stable ref and native
   job (or Events publication) together. A rollback leaves the earlier original
   unresolved. After a lost acknowledgment, check the reported ID with `get_notification`.

The old explicit host default is preserved when no ref is supplied. A discovered Linq
binding does not automatically become a global default. Identical same-turn retries
return the original; changed content conflicts. Configuration changes do not release
blocked updates or change a selected recipient. A blocked save leaves a live
conversation open for an answer. See [when a save ends a turn](README.md#capture-and-identity).

The [Eve durable notification pattern](https://eve.dev/docs/patterns/durable-cross-channel-notifications)
separates authored custody from delivery, and the
[AWS transactional outbox pattern](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html)
requires atomic dispatch admission plus duplicate handling. Two local transactions
are deliberate: dispatch failure cannot roll back the earlier authored intent.

## Native queue owners and compatibility

New ordinary transport work uses `jobber.notification.background`; Claude uses
`jobber.notification.claude.<recipient-hash>`; Events has no worker job. Queue policy
remains `exclusive`, with unchanged native retries/retention and recovery cadence.
Originals retain queue name as well as job ID, so recovery never searches/retries the
wrong queue. Admission rejects an unrelated native job before allocating an attempt.
The background adapter switch is exhaustive; Linq uses its [official SDK sender](LINQ.md),
and an unsupported adapter fails before external work.

pg-boss `work(name)` claims a queue; payload inspection is not a receiver filter.
Returning completes a claimed job and throwing spends retries. Native owner queues
therefore prevent the wrong receiver from claiming work rather than inspecting and
rejecting it afterward. No custom claim loop, broker or parallel outbox is added.
[Workers](https://pgboss.io/api/workers#work-name-options-handler),
[queues and exclusive policy](https://pgboss.io/api/queues),
[pinned fetch options](https://github.com/timgit/pg-boss/blob/1867b043fde7cf79c5cadd24a955e3478a391b89/src/types.ts).

Schema initialization preserves legacy selected rows and gives them the original
`jobber.notification` queue identity. Their native jobs, attempts, retry counts,
cancellations and uncertainty stay unchanged. That queue is consumed only when all
unfinished legacy originals have the same still-configured recipient as the consumer.
Transport repairs do not split that identity. Mixed or unconfigured legacy recipients
remain untouched with a startup diagnostic, requiring explicit repair rather than
cancel/requeue/reset migration. New rows never enter that legacy queue.

Recovery keyset-pages only selected nonaccepted/nonpublished IDs and rechecks under
lock. Unresolved rows create no jobs/attempts and do not count as pending. The new
`notification_pending_v3` partial predicate matches those literal query conditions.
Accepted follow-up lookup uses `(destination_ref,created_at DESC,id DESC) WHERE
delivery='accepted'`, current authority and an inbound-time upper bound. Unquoted
questions retrieve the most recently authored accepted original and its factual
evidence. A Telegram reply adds a [receipt check](https://www.postgresql.org/docs/18/functions-subquery.html#FUNCTIONS-SUBQUERY-EXISTS)
on the accepted attempt using [the message ID](https://www.postgresql.org/docs/18/functions-json.html)
as a [bound parameter](https://node-postgres.com/features/queries#parameterized-query).
Matching an old part can visit earlier originals in that destination.
It never presents a pending/uncertain original as seen or scans transcripts.
[PostgreSQL partial indexes](https://www.postgresql.org/docs/18/indexes-partial.html),
[multicolumn ordering](https://www.postgresql.org/docs/18/indexes-multicolumn.html).

Startup uses ordinary additive columns and replacement-index naming, before consumers.
[ALTER TABLE](https://www.postgresql.org/docs/18/ddl-alter.html) preserves existing data;
constant defaults avoid table rewrites for each added column. The initial destination-ref
backfill keyset-pages existing selected rows in batches of 100, using one bulk
`UPDATE ... FROM jsonb_to_recordset` per page. The source IDs are primary keys, ensuring
one source match per target; the JSON contains only ID/ref pairs. This bounds memory
and round trips without repeated prefix scans or native job mutation.
[PostgreSQL JSON recordsets](https://www.postgresql.org/docs/18/functions-json.html),
[UPDATE join contract](https://www.postgresql.org/docs/18/sql-update.html#SQL-UPDATE-NOTES). Startup DDL may lock tables and index creation scans retained rows; this is
not a nonblocking large-backlog migration. No ongoing transcript/catalog duplication
is introduced. Runtime discovery reads one enrollment's indexed compact bindings;
accepted lookup is bounded to one original, recovery retains its existing O(pending)
work, and message bodies are loaded only for inspection/delivery.

## Observed local qualification

The authenticated no-model MCP fixture reproduced the old missing-destination failure,
then retained unresolved and actual selected originals through full Eve/PostgreSQL
restart. Actual setup proof matched current built enrollment before isolated import.
An unestablished reference remained blocked; revoked enrollment listed no binding and
rejected selection. No provider or phone send occurred.

A copied stopped pre-change database preserved every prior original field and native
created-job metadata through migration. Actual Claude SDK receiver/reconnect/confirmation
processed only its scoped queue while legacy and background jobs remained created.
A native background claim selected only its intended original. Native completed-job
recovery replaced its job without changing content/ref; native cancellation remained
cancelled across recovery/restart. Existing Events publication/replay checks cover its
separate path. These local protocol clients are not actual Claude/phone receipt.

Empty accepted Linq lookup is observed; a real local MCP client confirmation also qualified
positive lookup, cutoff ordering and revoked-host rejection. The background worker retained
a definitely-unsent authorization failure with null global destination and revoked Linq
enrollment, leaving unresolved originals untouched. Positive Linq acceptance/follow-up
requires a real send. These checks do not cover same-turn model retry, live inbound
admission, delivery or phone receipt. These checks used a development SDK.
The [published SDK installation](../docs/find-jobs.md#published-sdk-installation)
covers the later clean build.

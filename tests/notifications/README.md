# Public notification checks

This isolated native Eve project reexports the actual Jobber tools through an authenticated
MCP channel with `agent: false`. It invokes no model. It uses the installed maintained Eve
extension and a real isolated PostgreSQL database prepared by Jobber's ordinary storage
initializer. Do not substitute a database/host stub or invent a recipient/receipt.

Run native Eve dev for this fixture, with its own workflow directory and the required
`NOTIFICATION_CHECK_PASSWORD`, `JOBBER_SCHEDULER_DATABASE_URL` and
`JOBBER_NOTIFICATIONS_CONFIG`. Initialize MCP first, then run `node --test check.mjs` with
`NOTIFICATION_CHECK_ENDPOINT` and that password. The test sends the negotiated protocol
version header and checks public tools, not a private execute callback.

For a discovery-only check, use an isolated home and set `NOTIFICATION_CHECK_REFERENCES`
to the comma-separated authorized references from the setup review. Keep the same
configuration in `JOBBER_NOTIFICATIONS_CONFIG`. Omit the result and delivery flags.
Restart after removing one receiver and repeat with the remaining references.
This checks the public tool's authorization list without invoking a sender.

For persistence checks, keep the worker stopped and set `NOTIFICATION_CHECK_RESULT`
to a private output file. With `NOTIFICATION_CHECK_UNRESOLVED=1`, omit the target
to check a blocked save. Otherwise set `NOTIFICATION_CHECK_SELECTION` to a verified
`destination_ref` from the public list for a queued receiver. After restarting
both Eve and PostgreSQL, repeat with `NOTIFICATION_CHECK_READ_ONLY=1` to compare
the whole retained result. `NOTIFICATION_CHECK_DISCOVERY=1` also checks a real
legacy Linq setup binding and an unavailable selection.

To exercise replay, use the same isolated database and settings in the test process.
Provide at least one other authorized choice and set `NOTIFICATION_CHECK_REPLAY=1`.
Each [direct MCP call](https://eve.dev/docs/channels/mcp#publish-the-agents-tools)
gets a new virtual turn. The check reuses the real returned origin at the storage
boundary, tries a different recipient and a correction, then checks public readback
and [native jobs by key](https://pgboss.io/api/jobs#findjobs-name-options).
Run for both pending and blocked updates. A model retry remains a separate live check.

After a root build, set `PROBE_DIRECTORY` to a private directory and run
`node --test turns.mjs` with the saved direct-call result. This launches a separate
local Eve fixture. [Development dispatch](https://eve.dev/docs/schedules#trigger-a-schedule-while-iterating)
and a [hook that cancels before inference](https://eve.dev/docs/guides/hooks#cancel-the-running-turn-from-a-hook)
check which real session sources are silent. The hook also checks the tool’s
delegation setting and completion predicate on the saved result. Native Markdown
and reply-posting schedules must require an explicit choice in the absence of
a policy. A saved selected result also checks that its reference passes the
policy step. This separate fixture makes no attempt to dispatch it. A live answer,
the tools offered to a delegated copy and scheduled model completion require real turns.

Separate local checks cover transaction interruption,
native retry, deletion recovery and process cleanup. See
[the notification contract](../../notifications/README.md) for their scope.

`linq-delivery.mjs` is a no-send SDK check. Supply the actual selected original (or
the existing discovery capture) as `NOTIFICATION_CHECK_LINQ_ORIGINAL`, remove any real
`LINQ_API_KEY`, and run `node --test linq-delivery.mjs`. The official SDK gets an
already-aborted signal and a local unused credential; it never reaches fetch.

`linq-worker.mjs` inspects that original through the same public MCP endpoint after
the real worker has run without credentials. It proves retained failure, immutable
content/recipient/time, and exclusion of the capture's unresolved original. With a
controlled interruption after the real submitting boundary, set
`NOTIFICATION_CHECK_PRIOR_SUBMISSION=1` to check that the later credential failure
preserves uncertainty. `NOTIFICATION_CHECK_WORKER_RESULT` saves readback for the
existing full-restart check. Use only a copied stopped fixture database.

`follow-up.mjs` uses `NOTIFICATION_CHECK_ACCEPTED_ORIGINAL` (a genuine confirmed
original or the existing client protocol capture), `JOBBER_SCHEDULER_DATABASE_URL`
for its owned fixture and matching `JOBBER_NOTIFICATIONS_CONFIG`. Run
`node --test --test-force-exit follow-up.mjs`; the test process owns its read-only
producer connection, and the fixture owner must stop PostgreSQL afterward. This
demonstrates generic factual context, earlier-cutoff exclusion and revoked-authority
rejection. It does not substitute a local-client confirmation for Linq acceptance.
The native [test-force-exit contract](https://nodejs.org/api/cli.html#--test-force-exit)
finishes the test process after all tests settle; it predates the qualified Node 26.14.
No real Linq accepted original is currently available; actual phone follow-up remains
separate live qualification. `NOTIFICATION_CHECK_CONTEXT_RESULT` saves its evidence.

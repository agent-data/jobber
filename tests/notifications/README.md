# Public notification checks

This isolated native Eve project reexports the actual Jobber tools through an authenticated
MCP channel with `agent: false`. It invokes no model. It uses the installed maintained Eve
extension and a real isolated PostgreSQL database prepared by Jobber's ordinary storage
initializer. Do not substitute a database/host stub or invent a recipient/receipt.

Run `npm ci` at the root of a private checkout. Leave this fixture without its own
`node_modules` so the reexported tools and server resolve the same patched Eve.
From `tests/notifications` use
`../../node_modules/.bin/eve dev --host 127.0.0.1 --port <unused-local-port>`
with an isolated home, a private workflow directory and the required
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

For Telegram, supply the latest accepted public readback for one paired chat and
topic. Also set `NOTIFICATION_CHECK_EARLIER_TELEGRAM` to a different, earlier
accepted readback in the same destination. Use one multipart result to verify
each stored message ID. The check reads the original findings for each part.
Only the owner-led reply journey can verify what Telegram forwards to Eve.

## Assistant receivers

Use the same isolated, authenticated tools-only project. Set `ASSISTANT_RECEIVER_RESULT` to a new private path. Use owner-authored local test settings only. Leave `NOTIFICATION_CHECK_RESULT` unset. Never run these diagnostics against real accounts or a personal installation.

* For `node --test assistant-receivers.mjs`, configure both hosts’ direct chats with a selected topic and their separate actions under matching connection IDs. Include an Events receiver. Give each HTTP target a different unused numeric loopback port and a distinct temporary `JOBBER_HERMES_` or `JOBBER_OPENCLAW_` variable name with a disposable value. Keep workers stopped. The check observes discovery and saves three pending originals. Restart Eve and PostgreSQL with `NOTIFICATION_CHECK_READ_ONLY=1` to compare readback.
* To exercise refused delivery separately, check the isolated queue contains only the three intended test originals. Confirm all three ports are closed. Run the existing worker there, wait for each refusal and stop the worker. Set `ASSISTANT_CHECK_REFUSED=1` on the read-only check. It verifies each actual port, adapter boundary, pending state and original after restart. With an unused loopback proxy at a different port and [Node proxy support](https://nodejs.org/api/cli.html#node_use_env_proxy1) enabled for the worker, this also checks local credentials bypass the proxy.
* With those test credentials unset, run `node --test assistant-webhooks.mjs` with the original result path. The check binds each selected unused port locally and uses ephemeral keys. It [closes the socket](https://nodejs.org/api/http.html#messagesocket) after reading each request. No host response is simulated. The check verifies authentication, exact retained content, uncertainty and absence of another submission during reconciliation.
* For `node --test ../mcp-events/check.mjs`, use an explicit legacy Events receiver and add a second with the same destination ID on another connection. Set `EVENTS_CHECK_RESULT` to a new private file. This adds concurrent clients, explicit selection, bidirectional isolation, cross-scope cursor rejection and replay to the existing public publication and ordering check. The [managed setup check](../../skills/jobber-setup/references/mcp-events.md) separately covers command authorization after withdrawal.

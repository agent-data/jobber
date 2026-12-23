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

`NOTIFICATION_CHECK_RESULT` enables persistence/readback and saves the real returned
original to that file. With `NOTIFICATION_CHECK_UNRESOLVED=1`, use no configured destination and assert retained blocked custody. Otherwise use an actual verified destination; no dispatch worker is needed. After stopping/restarting the owned Eve/PostgreSQL processes, use the same file
with `NOTIFICATION_CHECK_READ_ONLY=1` to compare the retained public result. `NOTIFICATION_CHECK_DISCOVERY=1` additionally checks a real trusted-setup binding, blocked unknown selection and selected retention. Seed only verified proof through the existing storage setup owner; do not fabricate webhook or receipt records. Direct native
tool calls get new virtual turns; this is not same-turn model retry qualification.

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

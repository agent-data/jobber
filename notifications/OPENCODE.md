# OpenCode native notification contract

The [optional project](../optional/opencode/package.json) pins the client `@opencode-ai/sdk` to **1.18.18**.
Its client-only `/v2/client` export ships in V1 and exposes the ordinary `client.session` methods.
[Eve MCP callers](https://eve.dev/docs/channels/mcp#invoke-the-agent) and worker startup need no delivery client.

As in [ESLint’s optional loader](https://github.com/eslint/eslint/blob/v9.39.1/lib/config/config-loader.js#L125-L166),
load the dependency when the feature is used. For a private session check or selected delivery,
`openOpenCode(destination, signal)` resolves the [verified local copy](../optional/README.md#how-preparation-works)
on every open. This costs a local check but picks up repairs without restarting the worker.
The opener checks [cancellation](https://nodejs.org/download/release/v26.14.0/docs/api/globals.html#abortsignalthrowifaborted)
before and after loading, then verifies ownership with `session.get`. For a private check, close the
returned handle without submitting anything. A missing client blocks that operation before host access.

## Check the server

Jobber installs no OpenCode server. Check the existing host separately before using it for updates. For `opencode serve` installations managed by npm, pnpm or Bun, the [V1 server advisory](https://github.com/anomalyco/opencode/security/advisories/GHSA-632h-h47v-g4x4) lists `opencode-ai` from 1.14.30, including 1.18.18, with the fix in 1.18.22. The separate [V2 advisory](https://github.com/anomalyco/opencode/security/advisories/GHSA-6rrh-crf8-pfvx) covers `@opencode/cli` 2.0.0 through versions before 2.2.6.

Resolve affected versions with the owner. A security fix alone does not establish session compatibility. The [V2 network client](https://opencode.ai/docs/build/client) is a different package. Verify the actual host and session before binding.

## Ingress, owner, and selection

The pinned [SDK contract](https://github.com/anomalyco/opencode/blob/31406ccc51b4bd2a4e1e086b2bcaa5f7f804f26d/packages/web/src/content/docs/sdk.mdx#sessions)
documents `session.prompt({noReply:true})` for context without a new response.
The [implementation](https://github.com/anomalyco/opencode/blob/31406ccc51b4bd2a4e1e086b2bcaa5f7f804f26d/packages/opencode/src/session/prompt.ts#L1049-L1071)
saves the message and parts before returning, without entering the model loop.
`promptAsync` returns before that work finishes and is not the selected custody boundary.

Jobber uses the explicit owning URL, directory, optional workspace and session ID.
The [client routing](https://github.com/anomalyco/opencode/blob/31406ccc51b4bd2a4e1e086b2bcaa5f7f804f26d/packages/sdk/js/src/v2/client.ts)
keeps GET scope in query parameters. The adapter checks returned owner fields.
It neither launches a server nor edits host configuration. A separate server does not establish ownership of the intended session.

[Native Basic authentication](https://github.com/anomalyco/opencode/blob/31406ccc51b4bd2a4e1e086b2bcaa5f7f804f26d/packages/web/src/content/docs/server.mdx#authentication)
uses the configured password and optional username, whose native default is `opencode`.
Jobber stores credential environment names with the route. It reads values privately at delivery.
Credentials embedded in a retained URL are rejected to preserve the existing secret-custody requirement.

The adapter reads the selected session again immediately before submission.
It passes the actual available agent, model and variant, including native `default` when present.
[Omitted fields](https://github.com/anomalyco/opencode/blob/31406ccc51b4bd2a4e1e086b2bcaa5f7f804f26d/packages/opencode/src/session/prompt.ts#L638-L689)
can select the default agent or agent model. Absent session fields retain native fallback semantics.
The read and submit are separate operations. A concurrent human selection change can race them.
There is no claimed atomic preserve-selection precondition. This remains a live qualification check.

## Original custody and recovery

One text envelope carries the exact retained message, original time, notification/attempt IDs,
finding references and external attribution. Eve origin is provenance, not an MCP invocation ID.
Native plugins can add other parts. Acceptance requires the complete original envelope in a saved text part.

After the POST, the adapter reads its returned message ID through native `session.message`.
The matching user-role message supports **persisted input**, not processing, display or human reading.
[Native persistence](https://github.com/anomalyco/opencode/blob/31406ccc51b4bd2a4e1e086b2bcaa5f7f804f26d/packages/opencode/src/session/prompt.ts#L1035-L1071)
writes message and parts separately. Existence of an ID alone is insufficient.

A lost response remains uncertain. Recovery follows native
[message pagination](https://github.com/anomalyco/opencode/blob/31406ccc51b4bd2a4e1e086b2bcaa5f7f804f26d/packages/opencode/src/session/message-v2.ts#L425-L465)
and [X-Next-Cursor](https://github.com/anomalyco/opencode/blob/31406ccc51b4bd2a4e1e086b2bcaa5f7f804f26d/packages/opencode/src/server/routes/instance/httpapi/handlers/session.ts#L108-L155)
until the saved pre-send boundary. Native pages arrive internally ascending, while cursors traverse older pages.
The 50-row working page is not a backlog limit. A missing boundary can require all retained history.

No matching full envelope means uncertainty remains. The adapter does not blindly resend.
This follows the [idempotent retry distinction](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/):
a correlation ID does not make an operation idempotent. OpenCode mints its own message ID.
Cancellation uses the native SDK request signal. It cannot retract an already persisted message.

SDK 1.18.18's public factory installs
[`wrapClientError`](https://github.com/anomalyco/opencode/blob/31406ccc51b4bd2a4e1e086b2bcaa5f7f804f26d/packages/sdk/js/src/error-interceptor.ts#L14-L48).
With `throwOnError`, decoded API failures become an Error whose cause holds `body` and
`status`. Every adapter request retains those two fields as `nativeEvidence` before
rethrowing the same error. This preserves the useful native message and retry/uncertainty
semantics. The shared append-only attempt events keep the evidence after a later failure
replaces pg-boss job output. No request headers, credentials, client or response objects
are serialized. Native transport errors without this SDK body/status contract remain native errors.

## Busy, stop, and approved undo behavior

`noReply` does not explicitly resume or abort a loop. An
[already active loop](https://github.com/anomalyco/opencode/blob/31406ccc51b4bd2a4e1e086b2bcaa5f7f804f26d/packages/opencode/src/session/prompt.ts#L1080-L1136)
can read the new input. Later host inference can incur model/context costs.

The user selected ordinary native behavior on December 10, 2026.
[Ingress cleanup](https://github.com/anomalyco/opencode/blob/31406ccc51b4bd2a4e1e086b2bcaa5f7f804f26d/packages/opencode/src/session/revert.ts#L91-L124)
finalizes a pending conversation undo and removes redo. Cleanup does not itself change project files.
There is no undo-specific waiting guard.

## Evidence and cost

Observed locally: normal configuration accepts the selected route, the real pinned client imports,
and a pre-aborted delivery rejects before a host connection. Envelope construction preserved the exact message, time and provenance from actual retained Eve output. No OpenCode server, session write, model call or personal configuration was used.

A local failure regression used the released SDK against an unmapped aiohttp route. The
actual native 404 text/status passed through the adapter into its durable attempt event,
remained after a later cancelled retry replaced job output, and survived PostgreSQL restart.
This is SDK/error-store evidence, not an OpenCode host response. Structured host API bodies
are source-supported by the pinned wrapper; they remain for live observation.

Host ownership, persisted rendering, selection preservation, busy/stop/undo behavior, interrupted-send
reconciliation and full follow-up/replay remain for the user's live journey.
The [setup reference](../skills/jobber-setup/references/opencode-notifications.md) includes that checklist.

For B message bytes, payload construction/JSON uses O(B) work and several overlapping buffers. A failed response of R bytes adds O(R) parsing/serialization and retained attempt storage; the already-decoded SDK body is retained without copying the full request or response object.
Recovery reads O(H) intervening history bytes with O(page bytes) client memory.
Each attempt adds session reads and a saved-message readback. Native HTTP pooling belongs to fetch.
No extra inference is requested by the adapter. Existing or later host loops may consume the added context.

# Find failure diagnostics

`agent/lib/postings.ts` converts thrown Find failures into a fresh Error containing
only diagnostic and recovery fields. It keeps `name`, `message`, `code`, `status`,
`kind`, request ID, phase, search ID, saved search document ID, idempotency key, and
cursor when present. SDK context still takes precedence over local fallback
context. A successful HTTP status does not imply a successful search operation.

## Contracts and choice

The [SDK 0.3.0 error type](https://github.com/agent-data/agent-data-js/blob/49d2a046c0c7c4666a728111b6a6d34794afa2e9/components/sdk/src/errors.ts#L20-L54)
can carry a request, response, response bodies and a cause.
[Job search methods](https://github.com/agent-data/agent-data-js/blob/49d2a046c0c7c4666a728111b6a6d34794afa2e9/components/sdk/src/jobs.ts) propagate the scalar failure
and recovery fields onto contextual errors. Its wrapper message preserves the
underlying Error message. Those objects serve the SDK caller. They are unsafe for a general logger because Request headers contain authorization.
See the installed package through `node_modules/@agent-data/sdk` for this pinned
contract. Version equality alone does not establish artifact equality.

[Eve 1.27 formats tool errors](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/instrumentation/tracing/eve/logging-telemetry-sink.ts#L48-L100)
by walking enumerable fields and causes. Keep only selected fields
on the outward error, including for source listing and cancellation. The native logger and tool
failure behavior remain in use. This follows [OWASP logging guidance](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html#data-to-exclude):
retain actionable diagnostics and correlation while excluding access tokens.
The change adds no sink, logger, SDK patch, retry, or evidence store.

The tradeoff is deliberate: routine failure output no longer includes the original
SDK stack, transport objects, or arbitrary nested causes. The original failure
message, classification, provider code, request ID, and recovery references remain.
The fresh stack identifies the owning Jobber boundary. Successful page evidence
and ordinary failed-detail evidence keep their existing storage path and content.
Existing log history is not rewritten.

## Cancellation and adjacent detail handling

[Eve 1.27’s call executor](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/execution/tool-port/call-executor.ts#L528-L540)
checks the turn abort signal before logging a tool failure. This change does
not replace the signal or its reason. Stopping an SDK wait still does not cancel
the accepted remote search.

The adjacent posting-detail catch used to rethrow the raw SDK error when its
signal was aborted. It now uses the same safe failure boundary for that case.
Ordinary SDK detail failures still become retained detail evidence. Non-SDK detail
errors keep their existing propagation. Eve's internal session-stream errors use
a separate class/cause check. Posting SDK callbacks only save Hindsight evidence.
They do not publish session-stream events or wrap those internal errors.

## Verification limits

An offline check using the published SDK interrupted listing and cancellation before dispatch. Both errors retained their classification and excluded the request, response, and cause. Cancellation retained the phase and search ID. This checks the local boundary only. Treat provider messages and recovery identifiers as private. Never share raw traces.

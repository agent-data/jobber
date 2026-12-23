# OpenClaw direct delivery and actions

Use [OpenClaw setup](../skills/jobber-setup/references/openclaw.md) to select finished text or an assistant action. Both use the existing worker. The local checks preserve distinct recipients. Neither native host journey has been qualified.

## Assistant action through a named hook

Choose `openclaw-action` only for requested processing. The [mapped agent route](https://github.com/openclaw/openclaw/blob/1cb84450d50ab14ed2bc8cdb3833eebf3a4d0da9/docs/gateway/config-hooks.md#L192-L229) chooses its instructions, agent, model, tools, session policy and any output. The host can incur charges. Jobber uses the [shared local transport](README.md#local-assistant-webhooks) to POST the same labelled update as a single `message` field. A dedicated hook token travels in the Bearer header. `Idempotency-Key` carries the original UUID.

A [single mapped admission](https://github.com/openclaw/openclaw/blob/1cb84450d50ab14ed2bc8cdb3833eebf3a4d0da9/src/gateway/server/hooks-request-handler.ts#L663-L682) returns HTTP 200, `ok: true` and a nonempty **host-generated** `runId`. The worker records `action_admitted` with the original, attempt and native receipt. Use that run ID to look for [completion](https://github.com/openclaw/openclaw/blob/1cb84450d50ab14ed2bc8cdb3833eebf3a4d0da9/docs/automation/cron-jobs/webhooks.md#L92-L128). Even a visible reply disposition does not prove arrival. Wake-only, explicit batch or partial replies cannot confirm a single admission. [Single-item fan-out can look identical](https://github.com/openclaw/openclaw/blob/1cb84450d50ab14ed2bc8cdb3833eebf3a4d0da9/src/gateway/server/hooks-request-handler-response.ts#L39-L78), so verify the effective mapping.

Exact plain-text [authentication and throttle failures](https://github.com/openclaw/openclaw/blob/1cb84450d50ab14ed2bc8cdb3833eebf3a4d0da9/src/gateway/server/hooks-request-handler.ts#L221-L250) and [204 with no action](https://github.com/openclaw/openclaw/blob/1cb84450d50ab14ed2bc8cdb3833eebf3a4d0da9/docs/gateway/config-hooks.md#L99-L122) leave work pending. Unmatched responses remain uncertain. [Hook replay](https://github.com/openclaw/openclaw/blob/1cb84450d50ab14ed2bc8cdb3833eebf3a4d0da9/docs/gateway/config-hooks.md#L242-L263) depends on matching token, path, resolved fields and key. Active entries remain until completion. Terminal entries expire after five minutes or eviction at 1,000. Restart clears this state. The worker cannot reconcile an uncertain action by resending it.

## Direct delivery through the CLI

The direct adapter sends finished Jobber text through `openclaw gateway call send --json`.
It uses the shared original, attempt, worker and recovery store. OpenClaw owns credentials,
channel delivery and transcript mirroring. No model call, host plugin or new daemon relays
this text. Setup is in [the OpenClaw reference](../skills/jobber-setup/references/openclaw.md).

The original direct contract is **OpenClaw v2026.12.7**, commit
`717efdcffbbea0a66b5c6113889e1d0562550e3c`. Local checks cover command composition and
failure handling. Successful native receipt parsing, display, follow-up and restart
behavior require a real host.

The [send schema](https://github.com/openclaw/openclaw/blob/1cb84450d50ab14ed2bc8cdb3833eebf3a4d0da9/packages/gateway-protocol/src/schema/agent.ts#L111-L132) and [result handling](https://github.com/openclaw/openclaw/blob/1cb84450d50ab14ed2bc8cdb3833eebf3a4d0da9/src/gateway/server-methods/send.ts#L632-L724) also apply to v2026.12.18, the release reviewed for hooks.

### Destination and native request

The destination stores `kind: "openclaw"`, a directly executable `executable`, `profile`,
`stateDirectory`, `configPath`, `gatewayUrl`, `agentId`, `channel`, `accountId` and `to`.
Optional `threadId` and `sessionKey` preserve an observed thread and native mirroring hint.
All these fields except the executable identify the recipient. Shared recovery checks
that identity before using the current transport. An executable repair does not retarget
an earlier original. The existing settings owner remains `JOBBER_HOME/config.json`.

The request uses native `message`, not `text`, and the original notification ID as
`idempotencyKey`. The envelope retains original time, authored text, finding references
and Eve provenance. It distinguishes external evidence from human instructions. An Eve
session ID is not a Jobber MCP invocation ID.
[SendParams schema](https://github.com/openclaw/openclaw/blob/717efdcffbbea0a66b5c6113889e1d0562550e3c/packages/gateway-protocol/src/schema/agent.ts#L133-L163).

The argument array includes `--profile` and `--expect-url`, with normal JSON serialization.
The latter asserts the exact resolved endpoint before connecting while preserving native
authentication. It does not select a new endpoint like `--url`. Host credentials are not
command arguments. Native state/config environment selectors bind the ordinary host CLI;
the adapter does not remove authority or routing markers.
[Native call contract](https://github.com/openclaw/openclaw/blob/717efdcffbbea0a66b5c6113889e1d0562550e3c/docs/cli/gateway/query.md#gateway-call-method),
[profile processing](https://github.com/openclaw/openclaw/blob/717efdcffbbea0a66b5c6113889e1d0562550e3c/src/cli/profile.ts#L137).

Native container routing requires separate owner inspection during setup. An inherited
`OPENCLAW_CONTAINER` forwards the explicit profile and expected URL as arguments. It does
not forward the host's state/config environment selectors into the container. Its Gateway
state and credentials belong to the container. The endpoint assertion remains effective,
but matching a loopback URL does not establish matching state across containers. Jobber
preserves this native behavior; it neither rejects nor silently clears the selector.
[Container forwarding](https://github.com/openclaw/openclaw/blob/717efdcffbbea0a66b5c6113889e1d0562550e3c/src/cli/container-target.ts#L100-L181).

Literal `send` targets a messaging channel and rejects internal `webchat`. The native
handler resolves the target, agent, account and optional thread/session route. Native
transcript mirroring remains with that owner. This route does not insert a turn into an
arbitrary Control UI conversation or guarantee the current agent context contains the text.
[Routing and effect boundary](https://github.com/openclaw/openclaw/blob/717efdcffbbea0a66b5c6113889e1d0562550e3c/src/gateway/server-methods/send.ts#L441-L724).

### Receipt, failure and replay

A zero-exit native JSON result must match the original `runId` and selected `channel`.
The stored receipt retains available native message/channel identifiers. Its evidence is
`channel_delivery_reported`, not screen rendering or human reading. Suppression, partial
failure and retained native queue custody are not successful full delivery.
[Native result/error builders](https://github.com/openclaw/openclaw/blob/717efdcffbbea0a66b5c6113889e1d0562550e3c/src/gateway/server-methods/message-operation-result.ts#L33-L143).

Before spawning, the shared worker commits uncertainty. A real failure to start the
process is definitely unsent. The pinned CLI's `gateway_credentials_required` error and
exact pre-connect destination-mismatch error also establish no dispatch. Other nonzero
exits, missing/malformed output, cancellation after process start and generic native
request/transport errors remain uncertain. Partial and queued details remain attached
to the attempt, without resending the whole update or claiming accepted custody.

The native transport error holds `requestDispatched` internally, but its JSON formatter
omits that field and returns only the first message line. Neither `closed`, `timeout`
nor `retryable` alone proves non-delivery. Failed-attempt storage preserves useful native
JSON or invalid stdout, stderr when present, and actual process outcome once under
`nativeEvidence`. Routine operational events report the correlated failure without dumping
those payloads. Originals stay under their existing owner.
[CLI error output](https://github.com/openclaw/openclaw/blob/717efdcffbbea0a66b5c6113889e1d0562550e3c/src/cli/gateway-cli/gateway-action.ts#L16-L35),
[formatters and pre-connect failures](https://github.com/openclaw/openclaw/blob/717efdcffbbea0a66b5c6113889e1d0562550e3c/src/gateway/call.ts#L116-L256),
[exact endpoint assertion](https://github.com/openclaw/openclaw/blob/717efdcffbbea0a66b5c6113889e1d0562550e3c/src/gateway/call.ts#L521-L523).

The send cache is a process-local Map with five-minute/1,000-entry pruning, despite one
helper's misleading persistent-dedupe comment. A stable ID supports correlation and
native same-process deduplication. It does not authorize resending an uncertain original
after restart, expiry or unknown cache continuity. This adapter has no supported durable
lookup for that key. Reconciliation reports the gap without another send. Proven unsent
originals use normal shared recovery with the same original identity and text.
[Cache owner](https://github.com/openclaw/openclaw/blob/717efdcffbbea0a66b5c6113889e1d0562550e3c/src/gateway/server-connection-state.ts#L237-L239),
[cache lookup](https://github.com/openclaw/openclaw/blob/717efdcffbbea0a66b5c6113889e1d0562550e3c/src/gateway/server-methods/inflight.ts#L6-L56),
[maintenance](https://github.com/openclaw/openclaw/blob/717efdcffbbea0a66b5c6113889e1d0562550e3c/src/gateway/server-maintenance.ts#L480-L546).
The established [idempotent retry pattern](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/)
requires the server's retained identity/effect contract to cover the retry interval. That
condition is not established across OpenClaw restarts.

### Process ownership, cost and observed checks

Node `spawn` uses arguments without a shell. The worker's actual abort signal cancels the
owned process, and the adapter awaits `close`, which follows exit/error and stdio closure.
It adds no timeout or kill escalation. OpenClaw retains its own call timeout, documented
as 10 seconds for this command. A timeout may follow delivery. A child that ignores
termination can delay cleanup; this code does not claim to manage native descendants.
[Node 26.14 process contract](https://github.com/nodejs/node/blob/v26.14.0/doc/api/child_process.md#child_processspawncommand-args-options),
[native call default](https://github.com/openclaw/openclaw/blob/717efdcffbbea0a66b5c6113889e1d0562550e3c/src/cli/gateway-cli/register.ts#L40-L49).

For B message bytes, O output bytes and K simultaneous attempts, serialization/parsing
costs O(B + O) per attempt and payload memory grows O(K(B + O)). JSON, argv, stream chunks
and parsed output can overlap. Each attempt adds native CLI startup, Gateway connection
and channel work; native splitting can add provider sends. OS argv limits remain real
failures rather than a new Jobber truncation rule. No inference relays the finished text.
Native host memory, latency and provider cost remain unmeasured.

Local evidence covers a retained real Jobber original's command composition, user-authored
settings, genuine ENOENT, a harmless process's nonzero exit and actual SIGTERM cancellation.
No process emitted an invented OpenClaw receipt. An isolated PostgreSQL 18.7 check retained
the real process failure under its actual attempt across database restart. The stored
original retained its real earlier Codex recipient; this is shared-store evidence, not
OpenClaw dispatch evidence. [Check instructions](../tests/openclaw/README.md) preserve that
boundary. Complete host qualification remains in the setup checklist.

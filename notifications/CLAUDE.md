# Claude Channels contract

This adapter is a separate local stdio MCP server. Ordinary Jobber conversation
remains on the existing authenticated HTTP MCP endpoint with its five agent tools.
The Channels connection uses `@modelcontextprotocol/sdk` **1.32.3**, whose latest
protocol is `2025-11-25`. It does not change the HTTP endpoint or globally change
Claude's negotiation settings. Claude's v2 client cannot register Channels on
`2026-07-28`; a server without that revision uses the earlier handshake.
[Claude protocol compatibility](https://code.claude.com/docs/en/mcp#push-messages-with-channels),
[supported protocol versions](https://github.com/modelcontextprotocol/typescript-sdk/blob/430ae35504035ccc309a7d199c74a12c20dd2962/src/types.ts#L50-L52).

## Ownership and startup

Claude spawns `scripts/claude-channel.mjs` for the explicitly selected session. The
prepared `--mcp-config` file supplies the Jobber home, Claude configuration directory
and selected session ID. It is not a user-wide MCP registration. The launcher checks
these identities against the recorded running Jobber selection before opening its
existing scheduler database. The runtime receipt now records the notification
selection used at startup, rather than reading a possibly newer requested setting.
Native `pg0 info` obtains the current database connection. No service is started,
stopped, migrated or adopted by the receiver.
[Session and MCP configuration flags](https://code.claude.com/docs/en/cli-reference#cli-flags),
[Channels subprocess ownership](https://code.claude.com/docs/en/channels-reference#overview).

The session ID is an explicit launch binding, not an authenticated claim made by
MCP. Claude supplies no documented Channels session-ID attestation or opt-in receipt.
Use the generated configuration only with its selected resume command. Loading it
in another session can route messages there. The server cannot detect a missing
Channels flag or an organization policy block. These limits require a later real
host check; successful MCP initialization alone is not channel readiness.
[Notification limitations](https://code.claude.com/docs/en/channels-reference#notification-format).

`Server.oninitialized` starts the receiver after the MCP client finishes initialization.
The native `claude/channel` capability and `notifications/claude/channel` method use
Anthropic's documented shape. `meta` contains identifier-only keys and string values.
The content remains the original authored message. Saved findings and originating
session provenance remain metadata, not arbitrary MCP invocation references.
[MCP lifecycle](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle#initialization),
[SDK callback](https://github.com/modelcontextprotocol/typescript-sdk/blob/430ae35504035ccc309a7d199c74a12c20dd2962/src/server/index.ts#L136-L152),
[notification shape](https://code.claude.com/docs/en/channels-reference#notification-format).

## Persistence, replay and confirmation

```mermaid
flowchart LR
  A[Eve notify_user] --> B[Original and native job in PostgreSQL]
  B --> C[Claude-owned stdio receiver]
  C --> D[Native channel event]
  D --> E[Client confirm_notification call]
  E --> B
  B -. unconfirmed original after reconnect .-> C
```

The existing scheduler retains periodic recovery and supervision. When Claude is
selected, it does not run a competing notification consumer. The session-owned
receiver uses native pg-boss `work`, with one job per fetch by default. Its startup
recovery re-admits pending originals through the same store. Each original retains
its destination. A receiver cannot confirm another destination's original.
[pg-boss workers](https://pgboss.io/api/workers#work),
[existing outbox/recovery contracts](README.md).

Before a possible write, the store commits `uncertain`, the attempt, and this
connection's identity under the original's row lock. A successful write still leaves
that state uncertain. An unconfirmed original is attempted once per connection;
periodic recovery on that connection does not repeatedly inject it. A later connection
replays the same original and attempt identity. A crash or lost confirmation may thus
produce a duplicate. No original expires or becomes a digest. This implements
Anthropic's event-state plus reply-tool pattern; it is not an exactly-once protocol.
[Anthropic confirmation pattern](https://code.claude.com/docs/en/channels-reference#notification-format),
[transactional outbox tradeoffs](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html),
[PostgreSQL row locking](https://www.postgresql.org/docs/18/explicit-locking.html#LOCKING-ROWS).

`confirm_notification` matches the notification, current attempt, destination and
connection that sent it. Its retained evidence says `client_reported_processing`
and includes the actual MCP client information. `accepted` means this confirmation
was stored. It does not mean native queue acknowledgment, independent host attestation,
visible display, or human reading. Repeating the same confirmation records no second
receipt. The ordinary `get_notification` result exposes that evidence and its time.
[Channels reply tools](https://code.claude.com/docs/en/channels-reference#expose-a-reply-tool),
[MCP tool error and annotation contracts](https://modelcontextprotocol.io/specification/2025-11-25/server/tools).

The SDK [closes the transport](https://github.com/modelcontextprotocol/typescript-sdk/blob/430ae35504035ccc309a7d199c74a12c20dd2962/src/server/stdio.ts#L37-L44)
if its [pending input buffer exceeds 10 MiB](https://github.com/modelcontextprotocol/typescript-sdk/blob/430ae35504035ccc309a7d199c74a12c20dd2962/src/shared/stdio.ts#L3-L22).
This limit applies to incoming client data. For outgoing updates, the SDK waits for stdout to drain.
Job cancellation or connection shutdown
interrupts this wait through Node's native AbortSignal APIs, then retains uncertainty.
The caller stops its owned pg-boss worker, closes MCP, and closes its database pool.
No independent delivery deadline is imposed. Interrupted transport does not undo bytes
already written. Process EOF and signals are lifecycle events, not delivery receipts.
[SDK stdio implementation](https://github.com/modelcontextprotocol/typescript-sdk/blob/430ae35504035ccc309a7d199c74a12c20dd2962/src/server/stdio.ts#L98-L107),
[Node abort listener disposal](https://nodejs.org/api/events.html#eventsaddabortlistenersignal-listener),
[Node combined signals](https://nodejs.org/api/globals.html#static-method-abortsignalanysignals),
[pg-boss owned worker shutdown](https://pgboss.io/api/workers#offworkname-options).

## Costs and evidence limits

For N originals of B average bytes and R attempts, retained originals take O(NB)
storage and attempt evidence takes O(R). A single dispatch loads and serializes one
original, O(B) work and memory with multiple native JSON/string buffers. Recovery
uses the existing indexed pages, not a backlog-sized in-memory set. pg-boss defaults
to a two-second polling interval while the receiver is open. The scheduler's existing
recovery cadence remains separately configurable. Claude model work can cost money
when it processes an event; the adapter itself makes no model call.

[Protocol checks](../tests/claude-channel/README.md) used real Eve tool calls, PostgreSQL 18.7, pg-boss 12.41.0 and SDK 1.32.3.
They observed exact original replay, uncertainty before confirmation, matching
confirmation, idempotent confirmation and no replay after confirmation. The test client
identifies itself as `jobber-native-sdk-check`, not Claude. Configuration checks ran
with Node 26.14.0. Installed Claude 2.1.341 was inspected with version/help only.

The complete Claude journey remains unqualified: actual opt-in and negotiation,
visible presentation, skill loading, user follow-up, busy/stop behavior, offline
recovery and host restart. Local persistence/protocol evidence does not establish
these facts. See [setup and verification](../skills/jobber-setup/references/claude-notifications.md).

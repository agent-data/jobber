# Connect a standard MCP Events consumer

Use this reference for the separate Jobber Events publisher. Ordinary MCP tools do not establish Events support.
The implemented endpoint uses protocol `2026-07-28` and the beta `io.modelcontextprotocol/events` extension over stdio.

## 1. Establish consumer support

Inspect the selected host's documented Events discovery, push subscription, cursor storage, duplicate handling, and model reaction.
Check that the host can retain a cursor across restarts. Resolve an unsupported consumer before promising replay.

Jobber has a separate [OpenCode V1 session adapter](opencode-notifications.md). Inspected OpenCode V2 watches can skip older, oversized, or failed events.
That V2 path does not qualify Jobber's full-original replay requirement. This setup does not upgrade OpenCode.

**Continue when:** The actual consumer supports this protocol and durable subscription state.

## 2. Prepare the selected destination

Reuse the intended conversation when the host can identify it. Keep one stable, non-private `destinationId` per receiving conversation or automation, scoped by `connectionId` where applicable. Preserve older unscoped references. If the host cannot associate the subscription with this chat, clarify the target before promising updates here.
Add a [receiver](notifications.md#1-establish-the-intended-destination) with `kind` set to `mcp-events` and `destinationId` set to that identity.
The identity binds the publisher to Jobber's selected destination. It is not a native host session attestation.

Set `REF` to this receiver’s `destination_ref` from setup and run `npm run setup:events -- --destination "$REF"`. Use the private file path it prints. The original `npm run setup:events` command and `mcp-events.json` still refer to the older singular setting.
Bind that command only to the intended receiving conversation. Every subscriber sharing the command can receive the same updates. Use those fields in the host's native MCP configuration. Preserve unrelated configuration. The preparation command does not register or start the host.

The publisher reads the ready runtime's existing PostgreSQL connection metadata. It does not start or migrate storage.
Keep the ordinary five-tool Jobber MCP connection for conversation and follow-up.
Make the complete `skills/jobber/` folder available through the consumer's supported skill mechanism.

**Continue when:** The intended host owns the publisher process and ordinary conversation access is available.

## 3. Establish cursor custody before updates

Discover the Events capability and list event types. Subscribe to `jobber.notification` with empty arguments through `events/stream`.
For the first subscription, omit `cursor` or use `null`. Both mean start from now, with no historical replay.
Persist the first `notifications/events/active` cursor in the actual consumer before notifications start.
Keep the subscription identity and the exact Jobber destination reference with that cursor. Save progress as the client handles events and heartbeats. Deduplicate by `eventId` within this subscription. Check that the consumer restores its state after restart.

For reconnect, send the saved cursor. Omit `maxAgeMs` for complete original replay.
A supplied `maxAgeMs` requests a history limit. The producer reports possible skipped originals through `truncated`.
Preserve that gap signal and use authoritative evidence when the missing history matters.

The client must use Events heartbeats for stream liveness. Its ordinary request timeout must not end a healthy subscription.
The SDK 2.5 client needs modern `versionNegotiation`. Its default handshake remains legacy. Use the documented pinned protocol mode for this endpoint.

**Continue when:** The actual consumer retains its first cursor and can resume that exact subscription.
If it cannot retain the cursor, report the replay gap. Keep the original updates in Jobber.

## 4. Check evidence and replay

`published` means Jobber retained the original in durable producer history. It does not mean a host processed or displayed it.
A resolved notification call is transport evidence only. The SDK can resolve a late send after its channel closes.
A returned cursor reports consumer position. Standard Events has no processing-confirmation tool.

Events retain the original ID, authored message, original time, finding references, and Eve provenance.
Use ordinary Jobber tools for follow-up. An Eve origin session is not an `agent_get` invocation ID.

With approval, observe discovery, subscription, visible conversation delivery, follow-up, restart, and complete original replay.
Record actual cursor persistence and duplicate behavior. A local SDK protocol check does not qualify an agent interface.

For withdrawal, cancel the host subscription and [remove its exact reference](notifications.md#1-establish-the-intended-destination). Rebuild and restart. Confirm the old command is refused and any retained sibling can still subscribe. Removing a caller registration alone leaves the receiver selected.

**Complete when:** The requested setup result and remaining host checks are explicit.

The owning [Events contract](../../../notifications/EVENTS.md) documents storage, protocol, lifecycle, and primary sources.

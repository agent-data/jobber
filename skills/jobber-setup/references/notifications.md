# Configure proactive updates

Use this reference for destination selection, delivery preferences, startup requirements, or missed updates. Read the selected host reference before applying host-specific settings.

## 1. Establish the intended destination

Reuse an [interactive terminal session](../../../docs/terminal.md), [chosen Linq direct chat](linq.md) or [paired Telegram private chat and topic](../../../docs/telegram.md). A pending Linq choice needs a matching ordinary direct message. These conversations need no extra address or host entry. For an authorized live check, ask Jobber to list established destinations. Discovery checks local authority. Reachability and display require separate evidence.

### Assistant receivers

For another host, check its nonsecret connection metadata. Preserve an explicit user choice. Otherwise, recommend one appropriate existing conversation from actual available usage information. Explain when the host supplies no reliable activity information.

Describe the proposed host and conversation in ordinary language. Resolve an ambiguous selection before binding it. Several connected clients do not imply permission to broadcast.

Keep Jobber settings in the selected `JOBBER_HOME/config.json`. For OpenCode, [prepare the client and check the existing session](opencode-notifications.md#identify-the-receiving-session) before saving. Add one entry to `notifications.destinations` per selected receiver. For separate accounts that can share an address, include the chosen `connectionId` from setup alongside the provider’s actual recipient fields. Retain the exact ID across repairs. Preserve any older `notifications.destination` and other settings. Keep host credentials and MCP registration with the host.

Review `destinations` in `npm run --silent setup -- --json`. To withdraw a host receiver, use `--remove-destination` with its exact `destination_ref`. Confirm the remaining choices before repeating with `--apply`. Rebuild and restart to activate edits. Removing the caller with `--remove ID` leaves a separate receiver intact. Withdrawing the receiver keeps installed software and leaves tasks that specified it without a usable address. Restoring that receiver can allow pending deliveries to resume. Reassign those tasks only at the owner's request.

For a host that owns the schedule, keep ordinary calls and replies with that host. A second schedule or callback is unnecessary. For work Jobber owns, confirm which result the user wants before preparing a receiver.

| Receiving assistant | What to check |
| --- | --- |
| [Dot](dot.md) | Dot can coordinate setup on a connected computer. Jobber has no built-in delivery to Dot. Leave those updates pending. |
| [MCP Events](mcp-events.md) consumer | Prefer an approved native subscription if the client can bind this exact chat, receive stdio push and retain its cursor. A subscription may start a model or tools. |
| [OpenClaw](openclaw.md) | Choose a direct Gateway send or a named hook for assistant work. Its [Events plugin](https://docs.openclaw.ai/automation/mcp-events#configure-the-callback) requires a public callback. |
| [Hermes](hermes-notifications.md) | Choose a direct route to a fixed chat or an agent route for processing. Its [Events implementation](https://github.com/NousResearch/hermes-agent/blob/a6a705983d77be85fa50121eb5f7768f4f6c321d/tools/mcp/events.py#L1-L10) uses webhooks. Neither host’s Events path consumes Jobber’s stdio feed. |
| [Claude Code](claude-notifications.md) | Claude Channels remains separate. Check the [Events beta](https://code.claude.com/docs/en/mcp#subscribe-to-events-from-an-mcp-server) from 2.1.345 for plan, model, interactive session, flags and approval. Exit or clear ends the subscription. Jobber interoperability and cursor recovery remain unverified. |
| [OpenCode](opencode-notifications.md) | Verify the intended V1 session privately. Check newer watches separately for replay gaps. |
| [Codex](codex-mcp.md) | The preview queue adapter remains unqualified. A [hosted-app event path](https://github.com/openai/codex/blob/cc8ab2ea5654c15673ca3095fee461c88429a0c3/codex-rs/app-server/src/request_processors/mcp_event_stream.rs#L47-L109) does not establish local subscriptions. |
| [Instinct](https://instinct.com/) | Messaging is documented. Local access, private registration and proactive delivery into the selected assistant chat remain unverified. |
| [Muse](https://platform.muse.ai/docs) | Connector submission is documented. No local receiver is verified. Keep Jobber private. |

MCP access, A2A discovery, subscription and visible arrival each need separate checks. Never switch a request for finished text to assistant processing, or skip requested processing by sending a direct message.

**Continue when:** The destination identifies a real intended conversation or action, and you know the configuration owner.

## Local assistant actions

An action can use the receiving assistant’s models and tools and incur charges. Explain its instructions and where results go. An action may deliberately have no output chat. Only choose it when the user requests that work.

For either host, verify its [Hermes](hermes-notifications.md#3-choose-a-route) or [OpenClaw](openclaw.md#5-bind-an-assistant-action) route first. Keep one stable entry per authorized action in `notifications.destinations`. Preserve unrelated entries.

| Field | What to enter |
| --- | --- |
| `kind` | `hermes-action` or `openclaw-action` |
| `connectionId` | The selected connection ID when applicable |
| `destinationId` | A stable, distinct, non-private name that identifies this action in discovery |
| `webhookUrl` | Exact HTTP or HTTPS endpoint at the host’s literal loopback address, usually `127.0.0.1`, with no credentials, query or fragment |
| `secretEnv` | A private variable **name** for this signing secret or token. Use a `JOBBER_` prefix so native CLI environment prefixes stay separate. |

Have the user enter the value privately with `npm run setup -- --credential NAME`, replacing `NAME` with that variable name. Check setup review, rebuild and restart with authorization. Confirm the effective purpose and reference in status. A credential repair preserves the reference. Changing the route, its name, host kind or connection changes the reference. Never repoint an existing route to a different purpose or recipient. Keep pending work on its original destination.

## 2. Explain the operating behavior

On first startup, check whether Jobber established the [default wake-up](daily-wake-up.md). Missing or blank notification preferences can block creation while other services are ready. Each independent Eve session reviews current context. Search work depends on current intent and instructions.

Jobber can select an established destination using the task, conversation context, and editable notification preferences. A task with a specific destination keeps it. If it disappears, the original stays saved and unsent. Use [missing-update diagnosis](troubleshooting.md#investigate-a-missing-update) before considering another send. Quiet completion sends no routine notification and preserves future wake-ups. The user can change timing, work pauses, and notification preferences through conversation. Interpret each request at its intended scope. Delivery recovery remains separate from research timing.

The machine, Jobber services, and supported receiving path must be available for immediate delivery. Closing the caller can leave Jobber running. A sleeping machine or unavailable receiver can delay updates. There is no desktop-alert fallback.

Jobber retains the original message, time, provenance, and finding references for recovery. Replay preserves those originals. It does not replace them with a new digest. Native acceptance, processing, visible display, and human reading are separate facts.

Explain the selected host's stop and reconnect behavior. Preserve an explicit stop. A connected transport does not prove that the host loaded the conversation or can display an update.

**Continue when:** The user understands what remains running and what can delay an update.

## 3. Check the requested setup

Complete the setup and connection checks the user requested or already authorized. Respect any stated review checkpoint. Existing approval remains valid within its scope.

Before adding paid work or an unrequested live test, describe the concrete messages, expected duration, model/data use, and service interruption. Ask only when existing authorization does not cover that work.

Check the selected connection, caller-skill availability, and destination binding separately. When an end-to-end check is in scope, observe the original update, native receipt, conversation display, and follow-up. Use real results and retained finding references. Observe replay when that behavior is part of the requested check.

**Complete when:** The requested setup has an observed result or an explained blocker. Distinguish configuration and transport checks from a qualified host journey.

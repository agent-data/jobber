# Configure proactive updates

Use this reference for destination selection, delivery preferences, startup requirements, or missed updates. Read the selected host reference before applying host-specific settings.

## 1. Establish the intended destination

A [terminal connection](../../../docs/terminal.md) establishes its session as a destination. [Linq setup](linq.md) uses the chosen direct conversation on each line. A pending choice needs a matching ordinary direct message. Neither needs a separate notification address. Ask Jobber to list the available destinations.

For another host, check its nonsecret connection metadata. Preserve an explicit user choice. Otherwise, recommend one appropriate existing conversation from actual available usage information. Explain when the host supplies no reliable activity information.

Describe the proposed host and conversation in ordinary language. Resolve an ambiguous selection before binding it. Several connected clients do not imply permission to broadcast.

Keep Jobber settings in the selected `JOBBER_HOME/config.json`. Add one entry to `notifications.destinations` per selected receiver. For separate accounts that can share an address, include the chosen `connectionId` from setup alongside the provider’s actual recipient fields. Retain the exact ID across repairs. Preserve any older `notifications.destination` and other settings. Keep host credentials and MCP registration with the host.

Review `destinations` in `npm run --silent setup -- --json`. To withdraw a host receiver, use `--remove-destination` with its exact `destination_ref`. Confirm the remaining choices before repeating with `--apply`. Rebuild and restart to activate edits. A removed receiver leaves tasks that specified it without a usable address. Reassign those tasks only at the owner's request.

For Codex, follow [Codex setup](codex-mcp.md). For Claude Code, follow [Claude notifications](claude-notifications.md). For Hermes messaging conversations, follow [Hermes setup](hermes-notifications.md). For OpenClaw, follow [OpenClaw setup](openclaw.md). For OpenCode, follow [OpenCode notifications](opencode-notifications.md). For compatible Events consumers, follow [MCP Events](mcp-events.md).

Other hosts need their own implemented adapter and version-specific qualification. Ordinary MCP access does not establish proactive delivery support.

**Continue when:** The destination identifies a real intended conversation, and you know the configuration owner.

## 2. Explain the operating behavior

The first normal start establishes the [default wake-up](daily-wake-up.md), even before the user describes an ongoing search. Each independent Eve session reviews current context. Search work depends on current intent and instructions.

Jobber can select an established destination using the task, conversation context, and editable notification preferences. A fixed task keeps its chosen destination. A missing choice can leave the original blocked. Quiet completion sends no routine notification and preserves future wake-ups. The user can change timing, work pauses, and notification preferences through conversation. Interpret each request at its intended scope. Delivery recovery remains separate from research timing.

The machine, Jobber services, and supported receiving path must be available for immediate delivery. Closing the caller can leave Jobber running. A sleeping machine or unavailable receiver can delay updates. There is no desktop-alert fallback.

Jobber retains the original message, time, provenance, and finding references for recovery. Replay preserves those originals. It does not replace them with a new digest. Native acceptance, processing, visible display, and human reading are separate facts.

Explain the selected host's stop and reconnect behavior. Preserve an explicit stop. A connected transport does not prove that the host loaded the conversation or can display an update.

**Continue when:** The user understands what remains running and what can delay an update.

## 3. Check the requested setup

Complete the setup and connection checks the user requested or already authorized. Respect any stated review checkpoint. Existing approval remains valid within its scope.

Before adding paid work or an unrequested live test, describe the concrete messages, expected duration, model/data use, and service interruption. Ask only when existing authorization does not cover that work.

Check the selected connection, caller-skill availability, and destination binding separately. When an end-to-end check is in scope, observe the original update, native receipt, conversation display, and follow-up. Use real results and retained finding references. Observe replay when that behavior is part of the requested check.

**Complete when:** The requested setup has an observed result or an explained blocker. Distinguish configuration and transport checks from a qualified host journey.

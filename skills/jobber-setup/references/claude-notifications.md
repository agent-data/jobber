# Receive Jobber updates in Claude Code

Use this reference to select a Claude destination, enable its channel, or recover missing updates.
Keep the ordinary [Jobber MCP connection](claude-mcp.md) for conversation and follow-up.
Claude delivery remains experimental. Check each conversation and receiver separately.

## 1. Check native prerequisites

1. Check the installed version with `claude --version`. Configuration inspection used Claude Code 2.1.341.
2. Check the current [Channels requirements](https://code.claude.com/docs/en/channels#research-preview) before changing the client.
3. Check Anthropic authentication through claude.ai or a Console API key.
4. For an organization, check its Channels policy permits this connection.
5. Explain the custom-channel development opt-in before proposing its launch.

Channels remain a research preview. Channels do not support Bedrock, Google Cloud's Agent Platform or Microsoft Foundry.
Team and Enterprise require explicit organization enablement. Console policy can also block Channels.
The development flag bypasses the plugin allowlist, not organization policy.
It works only in an interactive session. `-p` and the Agent SDK ignore that development opt-in.

This adapter uses the supported earlier MCP handshake on its own connection.
Keep the ordinary MCP connection's protocol settings. Do not change global negotiation settings for this adapter.

**Continue when:** The user understands the preview requirements and the selected client can use the native path.
Name an unmet requirement. Resolve a required upgrade with the user before changing their installation.

## 2. Bind the intended conversation

Select the actual Claude conversation and configuration directory with the user.
Use Claude's native session controls or an exact session ID the user already retained.
Explain any missing reliable metadata before asking for that information.
Do not substitute the most recent session for an explicit selection.

In `JOBBER_HOME/config.json`, add a [receiver](notifications.md#1-establish-the-intended-destination) to `notifications.destinations` using the fields below.

| Field | Value |
| --- | --- |
| `kind` | `claude` |
| `sessionId` | The exact selected Claude session ID |
| `configDirectory` | The absolute Claude configuration directory for that session |

Preserve the other settings. Apply the selected settings through the normal Jobber build and restart when authorized.
The running receipt must select the same destination before the receiver connects.
Existing originals retain their original recipient. Changing this setting does not redirect earlier updates.

Set `REF` to this receiver’s `destination_ref` from setup. From the selected checkout root, prepare the private channel file.

```sh
npm run setup:claude-channel -- --destination "$REF"
```

Use the printed file path and native resume command. The original no-argument command still prepares `JOBBER_HOME/claude-channel.json` for the older singular setting.
It neither launches Claude nor registers the receiver globally. It preserves a different existing file for explicit review.
The file contains local paths and destination identifiers. It contains no database or model credential.

**Continue when:** The prepared command identifies the selected session, Claude owner and Jobber installation.

## 3. Connect when the user is ready

Review the [ordinary Claude setup](claude-mcp.md) and make the `jobber` caller skill available.
The normal five conversation tools must remain connected.

Run the prepared command interactively when the user authorizes connection.
It uses `--resume`, `--mcp-config`, and `--dangerously-load-development-channels server:jobber-updates`.
Accept Claude's native trust and development-channel dialogs only for this reviewed receiver.
Check the startup channel notice and `/mcp` status.
Check that `jobber-updates` exposes `confirm_notification` beside the ordinary `jobber` MCP tools.

Use the private channel file only with its selected conversation.
MCP does not attest the conversation ID or report whether Claude enabled Channels.
Loading the same file in another session can deliver there. Keep one receiving session for this destination.
Do not put the channel entry in user-wide or project-wide MCP configuration.

Jobber, PostgreSQL and the receiving Claude session must remain available for immediate delivery.
Closing Claude leaves originals with Jobber for later replay. The receiver never opens a hidden Claude session.
It does not restart Jobber or PostgreSQL.

**Complete when:** The requested setup has an observed result or an explained blocker.
Saved configuration and connected MCP are separate from observed notification delivery.

## Confirmation and recovery

Claude queues events while busy and can process several together on its next turn.
Its notification protocol provides no acknowledgment. A successful write can still be dropped by policy or missing opt-in.
Jobber retains uncertainty until the caller invokes `confirm_notification` for the received event.
That call reports client processing. It does not prove display or human reading.

Unconfirmed originals replay after reconnect with their original identity, text and time.
A lost confirmation can cause a duplicate. Use the identity to recognize it.
The receiver does not repeatedly send the same original within one connection.
Follow [received updates](../../jobber/references/received-updates.md) for presentation and user follow-up.

For a failed stdio connection, use Claude's native `/mcp` reconnect control.
For an explicit stop, preserve the user's intent. Restart without the development-channel flag to stop receiving events.
Pausing future Jobber work is a separate conversation action. A host stop does not erase pending originals.
Check the running Jobber destination, selected configuration file and startup notice when messages do not arrive.
Do not mark an unconfirmed update delivered merely because the server connected.

## Later user test

Before an assistant runs paid work, sends a live update or interrupts an installation, agree on the concrete workload.
Then observe this complete journey:

1. The selected session loads the caller skill and uses the five conversation tools.
2. Approved background Jobber work saves a useful original and delivers it without manual polling.
3. The update appears in the intended conversation and its confirmation reports the correct acknowledgment level.
4. The user's follow-up reaches Jobber with valid invocation and finding references.
5. Reconnect replays missed originals with the same identities and times.
6. Busy processing, explicit stop and uncertain delivery retain their documented behavior.

Record actual versions, configuration, receipts, visible results and unresolved gaps.
Local protocol checks establish none of the host-display or model-behavior claims above.

## Supporting contracts

- [Channels prerequisites](https://code.claude.com/docs/en/channels) cover account, provider and organization controls.
- [Custom-channel opt-in](https://code.claude.com/docs/en/channels-reference#test-during-the-research-preview) specifies interactive development use.
- [Notification semantics](https://code.claude.com/docs/en/channels-reference#notification-format) specify metadata, ordering and missing acknowledgment.
- [Native reconnect](https://code.claude.com/docs/en/mcp#stdio-servers-that-exit-or-fail-to-start) specifies the stdio recovery action.
- [Implementation contracts](../../../notifications/CLAUDE.md) explain persistence, ownership, costs and focused evidence.

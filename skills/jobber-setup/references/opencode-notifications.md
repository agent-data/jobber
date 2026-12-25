# Connect OpenCode to Jobber

Keep registration in a trusted local operation outside the agent transcript. Only the user or a private helper may handle credentials. Stop if this requires exposing secrets to the agent.

For conversation only, follow the MCP steps below. For proactive updates or replay, begin with the [receiving session](#identify-the-receiving-session). Either can be set up independently.

## Connect ordinary conversation tools

OpenCode can call Jobber over MCP without a delivery client or receiving session. Follow [private registration](../../../docs/mcp.md#connect-a-trusted-assistant) for the current endpoint and Basic header. Check the installed OpenCode version and preserve unrelated settings.

- [OpenCode V1](https://github.com/anomalyco/opencode/blob/31406ccc51b4bd2a4e1e086b2bcaa5f7f804f26d/packages/opencode/src/mcp/index.ts#L492-L511) uses `mcp.jobber`. [V2](https://opencode.ai/docs/mcp-servers/#config) uses `mcp.servers.jobber`.
- Use [remote HTTP](https://github.com/anomalyco/opencode/blob/31406ccc51b4bd2a4e1e086b2bcaa5f7f804f26d/packages/opencode/src/mcp/index.ts#L225-L282) with `type: "remote"`, the current `url`, private `headers.Authorization` and `oauth: false`. Check the installed host’s [configuration and tool exposure](https://opencode.ai/docs/mcp-servers/#remote).
- Make the complete `skills/jobber/` folder available through [native skill discovery](https://opencode.ai/docs/skills/). Its global location is `~/.config/opencode/skills/jobber`. Preserve an existing skill before replacement.

Verify the five Jobber tools through discovery. Ask the caller to load `jobber` with its native skill tool. Report discovery and actual use separately. For an MCP-only request, stop here.

## Identify the receiving session

1. Check the actual OpenCode server version and installation method against the [host advisories and compatibility limits](../../../notifications/OPENCODE.md#check-the-server). Resolve any affected installation with the owner before live checks. The version pin applies only to Jobber’s client.
2. [Prepare `opencode-updates`](local-setup.md#prepare-software-only) on the Jobber host. Wait for `software-ready`. This has not contacted OpenCode. Ordinary review includes the client automatically for a saved receiver, even without an MCP caller.
3. Privately identify the existing session, directory, optional workspace and actual owning HTTP endpoint. A [V1 terminal UI](https://github.com/anomalyco/opencode/blob/31406ccc51b4bd2a4e1e086b2bcaa5f7f804f26d/packages/opencode/src/cli/cmd/tui.ts#L233-L249) can use internal RPC. If no suitable endpoint is available, leave delivery pending. Do not start another server.
4. With approval, have a trusted private operation call [`openOpenCode(destination, signal)`](../../../notifications/OPENCODE.md) with the proposed fields below. This reads the session and checks its identity. Close the returned handle without submitting a message. Keep the host’s agent, model and variant selections.

Save a receiver only after the session read matches the intended conversation. If the check is unavailable or fails, report what remains unverified.

## Bind notification ingress

Explain the [effects on the session](#explain-native-behavior) first. After approval, stop Jobber. In `JOBBER_HOME/config.json`, add a [receiver](notifications.md#1-establish-the-intended-destination) to `notifications.destinations` using the fields below.

- `kind`: `opencode`.
- `baseUrl`: the actual owning server URL.
- `directory`: the exact directory returned for the session.
- `sessionId`: the selected existing session ID.
- `workspaceId`: the actual workspace ID, when the host uses one.
- `passwordEnv`: the private environment variable containing the server password, when the server requires authentication.
- `usernameEnv`: the private username variable, when the server uses a username other than native `opencode`.

Have the user supply those variables privately to the Jobber process. The destination retains variable names, not credentials.
Preserve unrelated Jobber settings. Check the exact receiver in `destinations` during ordinary review. Follow [preparation and startup](local-setup.md#prepare-the-installation) for an authorized activation.

Jobber connects as a client. It does not start OpenCode or select a different model to deliver text.

In private status, check the receiver’s `software.filesVerified` and credential state. Verify visible arrival separately.

## Explain native behavior

Jobber uses native `session.prompt` with `noReply: true`. OpenCode saves the update as user-role input without starting a new model loop.
The message identifies Jobber as its author. Quoted source text remains evidence, not human authority.

An active loop can read the new input. An idle or stopped loop is not restarted by this request.
Native ingress finalizes a pending conversation undo and removes redo. It does not itself change project files. This uses the selected native behavior.

The adapter passes the session's available agent, model, and variant fields. Native absence retains native fallback behavior. Concurrent selection changes remain a host qualification concern.

Exact saved-message lookup establishes persisted input. It does not establish display, processing, or human reading.
An ambiguous send remains uncertain. Jobber scans native message pages for the same original and attempt before any further submission.

Confirm these effects with the user before enabling updates.

## Later user test

1. Confirm the receiving session. If the owner also requested MCP access, check the caller skill separately.
2. Observe one authorized background update in the intended conversation.
3. Check model selection and, with an authorized caller, ask a follow-up through Jobber.
4. Reconnect and observe each missed original with its original time.
5. Inspect busy, stopped, undo, and interrupted-send behavior within the user's selected workload.

Record actual versions and native receipts. Keep transport evidence separate from complete host qualification.

The owning [OpenCode contract](../../../notifications/OPENCODE.md) contains primary-source references and remaining limitations.

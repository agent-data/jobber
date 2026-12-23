# Connect OpenCode to Jobber

Keep registration in a trusted local operation outside the agent transcript. Only the user or a private helper may handle credentials. Stop if this requires exposing secrets to the agent.

Use this reference for OpenCode conversation tools, proactive updates, or replay. This adapter targets OpenCode 1.18.18. Check delivery in the intended conversation before relying on it.

## 1. Identify the receiving session

Inspect the installed version and native server configuration. Establish the actual URL, directory, optional workspace, and existing session ID.

A running TUI owns its server. A separate `opencode serve` command creates another server. Bind the server that owns the intended conversation.

Use the supported SDK session read to check the session ID and directory. Preserve its agent, model, and variant selections.

**Continue when:** The selected URL and native session identify the user's intended conversation. Resolve a required upgrade with the user.

## 2. Connect ordinary conversation tools

Keep the ordinary Jobber HTTP MCP connection separate from notification ingress.

Read the current Eve URL from the private `JOBBER_HOME/runtime.json`. Append `/eve/v1/mcp` to that origin.
Read the generated password from `JOBBER_HOME/connection.json` inside the private configuration operation.
Compose the Authorization header from `Basic ` plus Base64 of `jobber-local:<password>`.

Merge the intended `mcp.jobber` entry into the selected native OpenCode configuration. Use `type: "remote"`, the actual URL, and `headers.Authorization`.
Set `oauth: false` for Jobber's existing Basic authentication. Preserve unrelated entries and intentional settings. Keep the header out of chat and logs.

Make the complete `skills/jobber/` folder available through OpenCode's native skill discovery. Its global location is `~/.config/opencode/skills/jobber`.
Preserve an existing skill before replacement. Ask the caller to load `jobber` through its native skill tool during qualification.

**Continue when:** The five ordinary tools are available and the caller can discover the intended skill. Availability alone does not prove skill use.

## 3. Bind notification ingress

In `JOBBER_HOME/config.json`, add a [receiver](notifications.md#1-establish-the-intended-destination) to `notifications.destinations` using the fields below.

- `kind`: `opencode`.
- `baseUrl`: the actual owning server URL.
- `directory`: the exact directory returned for the session.
- `sessionId`: the selected existing session ID.
- `workspaceId`: the actual workspace ID, when the host uses one.
- `passwordEnv`: the private environment variable containing the server password, when the server requires authentication.
- `usernameEnv`: the private username variable, when the server uses a username other than native `opencode`.

Have the user supply those variables privately to the Jobber process. The destination retains variable names, not credentials.
Preserve unrelated Jobber settings. Follow the normal build and startup procedure for an authorized activation.

Jobber connects as a client. It does not start OpenCode or select a different model to deliver text.

**Continue when:** The configured route matches the actual session owner and required credentials are available to Jobber.

## 4. Explain native behavior

Jobber uses native `session.prompt` with `noReply: true`. OpenCode saves the update as user-role input without starting a new model loop.
The message identifies Jobber as its author. Quoted source text remains evidence, not human authority.

An active loop can read the new input. An idle or stopped loop is not restarted by this request.
Native ingress finalizes a pending conversation undo and removes redo. It does not itself change project files. This uses the selected native behavior.

The adapter passes the session's available agent, model, and variant fields. Native absence retains native fallback behavior. Concurrent selection changes remain a host qualification concern.

Exact saved-message lookup establishes persisted input. It does not establish display, processing, or human reading.
An ambiguous send remains uncertain. Jobber scans native message pages for the same original and attempt before any further submission.

**Complete when:** The user understands receipt meaning, active-loop effects, and native undo behavior.

## Later user test

1. Connect the selected host and load the caller skill.
2. Observe one authorized background update in the intended conversation.
3. Check model selection and ask a follow-up through Jobber.
4. Reconnect and observe each missed original with its original time.
5. Inspect busy, stopped, undo, and interrupted-send behavior within the user's selected workload.

Record actual versions and native receipts. Keep transport evidence separate from complete host qualification.

The owning [OpenCode contract](../../../notifications/OPENCODE.md) contains primary-source references and remaining limitations.

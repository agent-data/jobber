# Connect OpenCode to Jobber

Keep registration in a trusted local operation outside the agent transcript. Only the user or a private helper may handle credentials. Stop if this requires exposing secrets to the agent.

For conversations choose [OpenCode in setup](../../../docs/mcp.md#codex-and-opencode), confirm the user profile and decide whether to add the caller skill. For proactive updates, set up a [separate Events watch](#subscribe-to-updates) in a compatible OpenCode session. Jobber needs no OpenCode package.

## Connect ordinary conversation tools

OpenCode can call Jobber over MCP without a delivery client or receiving session. Follow [private registration](../../../docs/mcp.md#connect-a-trusted-assistant) for the current endpoint and Basic header. Check the installed OpenCode version and preserve unrelated settings.

- [OpenCode V1](https://github.com/anomalyco/opencode/blob/31406ccc51b4bd2a4e1e086b2bcaa5f7f804f26d/packages/opencode/src/mcp/index.ts#L492-L511) uses `mcp.jobber`. [V2](https://opencode.ai/docs/mcp-servers/#config) uses `mcp.servers.jobber`.
- Use [remote HTTP](https://github.com/anomalyco/opencode/blob/31406ccc51b4bd2a4e1e086b2bcaa5f7f804f26d/packages/opencode/src/mcp/index.ts#L225-L282) with `type: "remote"`, the current `url`, private `headers.Authorization` and `oauth: false`. Check the installed host’s [configuration and tool exposure](https://opencode.ai/docs/mcp-servers/#remote).
- Make the complete `skills/jobber/` folder available through [native skill discovery](https://opencode.ai/docs/skills/). Its global location is `~/.config/opencode/skills/jobber`. Preserve an existing skill before replacement.

Verify the five Jobber tools through discovery. If the owner chose the skill, ask the caller to load `jobber` with its native skill tool. Report discovery and actual use separately. For an MCP-only request, stop here.

## Subscribe to updates

1. Check that the installed OpenCode supports MCP Events and session watches. OpenCode 1.18.18 supports ordinary calls only. Leave the installation unchanged unless the owner requests an upgrade.
2. Explain the limits below. A prompt watch can wake a model and incur charges. Confirm the intended conversation and the owner’s approval before enabling it.
3. [Prepare the Events destination](mcp-events.md#2-prepare-the-selected-destination). Register its private command as a separate [local stdio server](https://opencode.ai/docs/mcp-servers/#local) in OpenCode. Set `type` to `"local"`. For `command`, use one array with the generated `command` first, then each entry in `args` in order. Use protocol `2026-07-28` or [automatic negotiation](https://opencode.ai/docs/mcp-servers/#protocol-version).
4. In the receiving session, authorize a watch for `jobber.notification` with empty arguments. Check that the subscription becomes active. Registering a server alone leaves the watch inactive.
5. With the owner’s approval, [check arrival and replay](mcp-events.md#4-check-evidence-and-replay) in the intended conversation. Report publication, observed arrival and any gaps separately.

### OpenCode 2.6.7 limits

A new watch starts with future updates. On reconnect with a saved cursor, OpenCode [requests at most one hour of history](https://github.com/anomalyco/opencode/blob/e78283a2217c8c7501c5b45a4687ab1781f8e8c2/packages/core/test/mcp/events.test.ts#L174-L185). A prompt watch [can skip an update and advance its cursor](https://github.com/anomalyco/opencode/blob/e78283a2217c8c7501c5b45a4687ab1781f8e8c2/packages/core/test/automation-event.test.ts#L937-L981) if the rendered prompt exceeds 32 KiB or the session rejects it. The limit includes instructions and serialized event data. Jobber keeps the original. See [publisher and consumer behavior](../../../notifications/EVENTS.md#opencode-watches).

### Older preview settings

A saved `opencode` receiver appears as `unavailable` in setup. [Remove its exact reference](notifications.md#1-establish-the-intended-destination) only at the owner’s request. Existing updates and fixed tasks retain their original destination. Select the new Events reference explicitly for future updates. Check any previous uncertain delivery before considering a resend.

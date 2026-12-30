# Connect OpenClaw to Jobber

Keep registration in a trusted local operation outside the agent transcript. Only the user or a private helper may handle credentials. Stop if this requires exposing secrets to the agent.

For ordinary calls, choose [OpenClaw in setup](../../../docs/mcp.md#prepare-private-access) and select the local profile. Verify the saved registration and optional skill there. Use this reference for manual checks, repair or separately approved delivery.
This adapter sends finished text to an existing messaging channel through the native Gateway.
It does not insert a turn into an arbitrary internal webchat or Control UI conversation.
Direct sends were checked against v2026.12.7 and reviewed again with actions at v2026.12.18. For assistant processing use the [named hook](#5-bind-an-assistant-action). The full host journey remains unverified.

## 1. Identify the native owner

Confirm the [selected Jobber installation](../../../docs/storage.md#installation) with the owner.
Inspect the selected OpenClaw executable, version, profile, state directory, configuration file, Gateway and agent.
Read the installed command help before using version-specific options.
Resolve a required upgrade with the user before changing the installation.

Use native `gateway status --json --require-rpc` to inspect the intended running Gateway.
Inspect the exact endpoint through native `status --json` and its `gateway.url` field.
Ordinary status can exit successfully while the Gateway is unavailable.
A successful read check does not prove channel readiness or write authority.

Inspect any native container selection, including `OPENCLAW_CONTAINER` in Jobber's environment.
Container routing forwards the profile and expected URL, but uses the container's own state and credentials.
Inspect that actual configuration when a container owns the Gateway.
Host state paths alone do not establish container identity, even when the loopback URL matches.
Preserve native routing and authority markers.

**Continue when:** The selected native owner and intended messaging conversation are clear, or the ownership gap is explicit.

## 2. Connect the conversation tools

Inspect existing `mcp.servers.jobber` configuration and preserve unrelated settings.
Read Jobber's current origin from its private runtime record.
Use the origin's `/eve/v1/mcp` endpoint and explicit `transport: "streamable-http"`.
An omitted transport selects native SSE instead.

For a saved MCP choice without an app, the [manual guide](../../../docs/mcp.md#manual-registration) can prepare private access before registration.
The separately approved operation stores the complete Basic header in the selected profile only.
Leave access pending if the profile or private storage is uncertain.
Reference it in `headers.Authorization`, for example `${JOBBER_MCP_AUTHORIZATION}`.
Keep credential values out of command arguments, reports and public files.
A shell export does not update an already running Gateway.

Use the native MCP configuration interface for the scoped change.
`mcp set` accepts a definition with the environment reference instead of the credential value.
`mcp configure` preserves other fields when updating its supported settings.
Resolve an existing OAuth entry explicitly: OAuth overrides the static Authorization header.
Preserve intentional tool policy and approval settings.

Use `mcp status` or `mcp doctor jobber` for configuration inspection.
At this source version, `probe` and `doctor --probe` require the Gateway to be stopped.
With a running Gateway, `mcp add` requires `--no-probe`.
A CLI `mcp reload` does not refresh another Gateway process.
Use the owning Gateway's supported configuration refresh when authorized.

**Continue when:** The effective entry selects Jobber, and the caller discovers the five conversation tools or reports a precise blocker.
Configuration inspection alone does not prove connectivity.

## 3. Make the caller skill available

If requested, verify the complete `skills/jobber/` tree and its references. Setup can reuse a matching skill or install it in the default agent’s workspace.
Use the selected state's managed skills directory when shared visibility is intended.
Preserve an existing skill until its ownership and contents are clear.
Inspect the winning `jobber` skill source and its policy eligibility through native skill controls.
Workspace skills take precedence over managed skills.
MCP initialization guidance has a native 2,000-character limit, so check skill loading separately.

**Continue when:** The intended agent can discover the complete caller skill from the expected source.
Check actual use separately in the intended conversation.

## 4. Bind a direct notification destination

Use actual native channel metadata to identify the agent, account, recipient and any thread.
Preserve the user's explicit choice. Resolve ambiguity before saving a destination.
In `JOBBER_HOME/config.json`, add a [receiver](notifications.md#1-establish-the-intended-destination) to `notifications.destinations` using the fields below.

| Field | Meaning |
| --- | --- |
| `kind` | `openclaw` |
| `executable` | The selected, directly executable native CLI |
| `profile` | The explicit native profile, including `default` when appropriate |
| `stateDirectory` | The existing native state directory |
| `configPath` | The existing native configuration file |
| `gatewayUrl` | The exact observed Gateway URL, without credentials |
| `agentId` | The selected native agent |
| `channel` | The actual messaging channel identifier |
| `accountId` | The actual channel account |
| `to` | The actual recipient or conversation target |
| `threadId` | Optional observed channel thread |
| `sessionKey` | Optional observed native session hint for routing and transcript mirroring |

The adapter uses native authentication and asserts the endpoint with `--expect-url`.
It does not require a token or password in Jobber's destination settings.
Internal `webchat` is not a native literal-send destination.
Review an intended Control UI ingress separately instead of substituting another conversation.

Apply the settings through Jobber's normal build and authorized restart.
Inspect pending work before startup, because normal recovery can resume delivery.
Originals retain their initial recipient. An executable repair can preserve that recipient.
Changing the destination does not redirect earlier originals.

**Complete when:** The running configuration selects the intended route, or the remaining binding requirement is explicit.
Record configuration readiness separately from observed delivery.

## 5. Bind an assistant action

For requested processing on Jobber’s computer, use a separate [local assistant action](notifications.md#local-assistant-actions) with `kind` set to `openclaw-action`. The host controls model and tool use. Check that the Gateway listens on loopback in Jobber’s network environment.

1. Check [Gateway hooks](https://docs.openclaw.ai/gateway/config-hooks) for the selected profile. Enable hooks only with approval. Use a dedicated strong hook token separate from Gateway login and MCP credentials. Check the intended configured agent and `allowedAgentIds`.
2. Choose one named path under the actual hooks base, usually `http://127.0.0.1:18789/hooks/<name>`. Inspect the **first** matching mapping. Select `action: "agent"`, a static `agentId` and the host’s instructions with `{{message}}` in `messageTemplate`. Leave external-content protection on. Avoid fan-out and changing dispatch fields such as `{{now}}`. The built-in `agent` and `wake` paths serve different purposes.
3. Confirm result policy. For chat output use explicit `channel` and `to`. Verify the effective account, recipient and any topic. Mappings default to the last channel and have no account field. Promise a specific chat only after verification. The default isolated session has separate history. Persistent context requires the host’s stable session key and policy.
4. With approval, validate the host configuration and load it through its [owning Gateway](https://docs.openclaw.ai/automation/cron-jobs/webhooks). Finish the private Jobber setup and check the action reference separately from any direct receiver.

**Complete when** the host mapping and Jobber action match or the missing step is explicit. A matching hook receipt identifies an admitted run. Check the host’s completion log by `runId`, its output and the actual recipient separately. The hook replay cache does not survive restart.

## Operating behavior and verification

Jobber, its worker, the selected Gateway and channel connection must be available for immediate delivery.
A literal send adds no model inference to relay the finished text.
Normal host follow-up can use its configured model and tools.
Use [OpenClaw caller guidance](../../jobber/references/openclaw-updates.md) for receipts, uncertainty and follow-up.
Respect an explicit stop through normal Jobber preferences and native host controls.
Stopping an agent turn does not retract a channel message or prove future updates stopped.

Agree on concrete messages, model use and interruptions before an assistant runs the live journey.
Then check:

1. The intended agent loads the caller skill and uses Jobber's five conversation tools.
2. Approved background work saves an original and sends it to the selected channel without manual polling.
3. The native receipt, displayed content and transcript context refer to that same original.
4. The user's follow-up reaches Jobber with valid invocation and finding references.
5. Proven unsent originals recover after availability returns with unchanged identities, text and times.
6. Restart, explicit stop and a controlled uncertain send preserve the documented recovery boundary.
7. For a separately authorized action, match the run ID, actual model work and result routing. Verify the other chats received nothing.

Retain actual versions, owner selection, receipts, visible results and gaps.
No local build or process check establishes this complete journey.

## Native contracts

- [Gateway calls](https://docs.openclaw.ai/cli/gateway/query#gateway-call-method) specify endpoint binding and status meaning.
- [MCP registry](https://docs.openclaw.ai/cli/mcp/registry) specifies owner, mutation and probe behavior.
- [MCP transport](https://docs.openclaw.ai/cli/mcp/transports) specifies Basic header references and transport selection.
- [Skill loading](https://docs.openclaw.ai/tools/skills#loading-order) specifies source precedence and agent visibility.
- [Implementation contracts](../../../notifications/OPENCLAW.md) pin routing, failure, replay, process and cost behavior.

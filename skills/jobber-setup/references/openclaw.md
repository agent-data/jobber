# Connect OpenClaw to Jobber

Keep registration in a trusted local operation outside the agent transcript. Only the user or a private helper may handle credentials. Stop if this requires exposing secrets to the agent.

Use this reference for OpenClaw MCP setup, caller skills, notification binding, or delivery diagnosis.
This adapter sends finished text to an existing messaging channel through the native Gateway.
It does not insert a turn into an arbitrary internal webchat or Control UI conversation.
The implementation targets OpenClaw v2026.12.7. Its complete host journey remains unqualified.

## 1. Identify the native owner

Follow [local setup](local-setup.md) to identify the actual Jobber installation.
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

Read Jobber's generated password from `JOBBER_HOME/connection.json` inside the private configuration operation.
Compose `Basic ` plus Base64 of UTF-8 `jobber-local:<password>`.
Store that full header in the selected Gateway's private environment or supported secret facility.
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

Install the complete `skills/jobber/` tree, including its references, in the selected agent workspace's `skills/jobber` directory.
Use the selected state's managed skills directory when shared visibility is intended.
Preserve an existing skill until its ownership and contents are clear.
Inspect the winning `jobber` skill source and its policy eligibility through native skill controls.
Workspace skills take precedence over managed skills.
MCP initialization guidance has a native 2,000-character limit, so check skill loading separately.

**Continue when:** The intended agent can discover the complete caller skill from the expected source.
Check actual use separately in the intended conversation.

## 4. Bind the notification destination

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

Retain actual versions, owner selection, receipts, visible results and gaps.
No local build or process check establishes this complete journey.

## Native contracts

- [Gateway calls](https://docs.openclaw.ai/cli/gateway/query#gateway-call-method) specify endpoint binding and status meaning.
- [MCP registry](https://docs.openclaw.ai/cli/mcp/registry) specifies owner, mutation and probe behavior.
- [MCP transport](https://docs.openclaw.ai/cli/mcp/transports) specifies Basic header references and transport selection.
- [Skill loading](https://docs.openclaw.ai/tools/skills#loading-order) specifies source precedence and agent visibility.
- [Implementation contracts](../../../notifications/OPENCLAW.md) pin routing, failure, replay, process and cost behavior.

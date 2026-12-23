# Receive Jobber updates through Hermes

Keep registration in a trusted local operation outside the agent transcript. Only the user or a private helper may handle credentials. Stop if this requires exposing secrets to the agent.

Use this reference for Hermes MCP access, caller-skill loading, notification routing, or missed updates.
Hermes delivery remains experimental. Check each conversation and receiver separately.

## 1. Select the native conversation

Read the installed Hermes version and its selected home/profile.
The implementation research covers Hermes v1.0.0. Check the actual version before changing configuration.
Resolve a required upgrade with the user. Preserve existing configuration and services.

Select the actual messaging platform, chat and optional thread with the user.
Use native conversation metadata or an exact reference the user retained.
This route delivers into a Hermes-connected messaging conversation. It does not inject input into arbitrary Hermes CLI/Desktop sessions.

Inspect the existing gateway and the selected platform adapter.
Use Hermes' native setup for missing prerequisites when that work is authorized.
The webhook gateway and destination adapter must remain running for delivery.
Closing a CLI window does not necessarily stop a separately running gateway.

**Continue when:** The selected conversation and native configuration owner are explicit.
Explain a missing native route instead of substituting a different receiving surface.

## 2. Connect the ordinary Jobber tools

Complete [local setup](local-setup.md) for the selected Jobber installation.
Check its actual service status and selected origin before registration.
Use that origin plus `/eve/v1/mcp`. An automatically selected port can change after restart.

Inspect any existing `mcp_servers.jobber` entry in the selected Hermes `config.yaml`.
Preserve unrelated entries and settings. Set this entry's `url` to the current Jobber endpoint.
Set its `headers.Authorization` to `${JOBBER_MCP_AUTHORIZATION}`.

Privately compose the full Basic header from Jobber's generated `connection.json` password and username `jobber-local`.
Store that complete header in the selected Hermes environment as `JOBBER_MCP_AUTHORIZATION`.
Preserve the credential value without displaying it in chat, logs or command arguments.
Hermes resolves `${VAR}` in MCP headers at connection time.
Its interactive Bearer-token prompt does not accept this Basic credential correctly.

Use `hermes mcp test jobber` when connection inspection is authorized.
Start a new session or use `/reload mcp` to load a changed entry.
Check the actual five conversation tools: `agent_start`, `agent_send`, `agent_get`, `agent_update`, and `agent_cancel`.

Install the complete `skills/jobber/` folder from the selected Jobber application, including its references.
Use the selected Hermes home's `skills/` directory, or an intentional `skills.external_dirs` location.
Inspect an existing copy before replacement. Preserve unrelated skills.
Check the winning `jobber` skill through native listing and viewing.
Project, local, creation-directory and external copies have different precedence.
A project-only skill does not establish availability in a messaging conversation elsewhere.

**Continue when:** The ordinary connection and actual caller skill are available, or their blocker is explicit.
These checks do not establish notification delivery or a model-driven conversation.

## 3. Bind the direct-delivery route

Inspect the actual webhook configuration under `platforms.webhook.extra.routes` in the selected Hermes home.
Choose a named route for this conversation. Preserve other routes.
Set its native fields as follows:

| Native field | Required meaning |
| --- | --- |
| `signature` | `generic` |
| `deliver_only` | `true` |
| `prompt` | The literal template `{message}` |
| `deliver` | The selected connected messaging platform |
| `deliver_extra.chat_id` | The fixed selected chat ID |
| `deliver_extra.thread_id` | The fixed selected thread, when applicable |
| `mirror_to_session` | `true` for native follow-up context |

Use a fixed chat/thread value rather than a payload template or mutable home-channel default.
Keep this route free of filters, scripts, extra skills, cron and coalescing.
It must deliver Jobber's complete authored text without another model pass.
Inspect the effective route, including any `extra` settings that override outer settings.

Use the route's configured HMAC secret, or its inherited private `WEBHOOK_SECRET`.
Keep the same value in Jobber's selected private environment under a named variable.
The signing key and the MCP Basic credential serve different connections.

In `JOBBER_HOME/config.json`, add a [receiver](notifications.md#1-establish-the-intended-destination) to `notifications.destinations` using the fields below.

| Field | Value |
| --- | --- |
| `kind` | `hermes` |
| `webhookUrl` | The actual `/webhooks/<route>` URL, including `/p/<profile>` when applicable |
| `platform` | The route's exact `deliver` value |
| `chatId` | The route's fixed chat ID |
| `threadId` | Its fixed thread ID, when applicable |
| `secretEnv` | The Jobber environment variable that holds the signing key |

Keep the secret value out of this JSON and the URL. Preserve other Jobber settings.
Apply configuration through the ordinary Jobber build and authorized restart.
Inspect the actual running destination after activation.
Existing originals retain their recipient. A changed selection does not redirect them.
Keep an existing route bound to its original conversation while it owns pending updates.

**Continue when:** Both configuration owners select the same inspected route and conversation.
Listener `/health` proves listener availability only. It does not prove that the channel or mirror works.

## 4. Explain receipts and recovery

A matching `delivered` receipt means Hermes reported channel adapter success.
It does not establish display, human reading or successful transcript mirroring.
The mirror is best effort and needs an existing native chat session.
It adds labelled Jobber content as a user-role turn without starting or steering a model.
Use [received updates](../../jobber/references/received-updates.md) for attribution and follow-up.

Jobber retains original text, identity, creation time and evidence references.
Known failures before send remain pending for automatic recovery through the existing worker.
After the listener returns, recovery can retry the same original without manual polling.
A lost response, `502` or `duplicate` leaves delivery uncertain.

Hermes records duplicate IDs before sending and keeps that cache only in the running process.
A duplicate response cannot prove that the earlier send succeeded.
There is no native durable direct-delivery lookup in the inspected release.
An uncertain original stays retained. The adapter reports that limitation instead of resending it automatically.
Inspect the actual destination and retained error before deciding what happened.

Preserve an explicit user stop. Pausing future Jobber work and stopping Hermes delivery are separate actions.
Explain any pending originals before an authorized restart or reconnection.

**Complete when:** The requested setup has an observed result or an explained blocker.
Distinguish saved settings, native transport checks and a qualified user journey.

## Later user test

Agree on concrete messages, model/data use, expected duration and service interruptions before an assistant performs live tests.
Then observe these native paths on the user's Hermes computer:

1. Load the caller skill and converse through the ordinary five-tool connection.
2. Run approved background work and follow its retained original through the actual native receipt.
3. Observe the update in the selected chat and thread without manual Jobber polling.
4. Ask a follow-up and check the actual mirror context and valid Jobber invocation references.
5. Make the listener unavailable, then observe automatic replay with the original identity and time.
6. Inspect a real failed send, same-ID retry and gateway restart without assuming durable deduplication.
7. Check missing mirror context and explicit stop using the selected native controls.

Record the actual version, profile, route, receipts, display and unresolved gaps.
A direct send alone does not qualify scheduled Jobber behavior.

## Contract references

- [Native webhooks](https://github.com/NousResearch/hermes-agent/blob/2e0157dd930767521e3f9ed1a7f61a7b59a0576d/website/docs/user-guide/messaging/webhooks.md) own routing, signatures and direct delivery.
- [Native MCP configuration](https://github.com/NousResearch/hermes-agent/blob/2e0157dd930767521e3f9ed1a7f61a7b59a0576d/website/docs/user-guide/features/mcp.md) owns headers, testing and reload.
- [Native skill locations](https://github.com/NousResearch/hermes-agent/blob/2e0157dd930767521e3f9ed1a7f61a7b59a0576d/website/docs/user-guide/features/skills.md#external-skill-directories) own lookup and precedence.
- [Implementation evidence](../../../notifications/HERMES.md) distinguishes observed checks, native source contracts and qualification gaps.

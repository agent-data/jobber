# Receive Jobber updates through Hermes

Keep registration in a trusted local operation outside the agent transcript. Only the user or a private helper may handle credentials. Stop if this requires exposing secrets to the agent.

For ordinary calls, choose [Hermes in setup](../../../docs/mcp.md#prepare-private-access) and confirm the local profile. Check the registration and optional skill in a new session. Use this reference for manual checks, repair or separately approved delivery.
Hermes delivery remains experimental. Check each conversation and receiver separately.

## 1. Select the native conversation

Read the installed Hermes version and its selected home/profile.
The delivery research covers Hermes v1.0.8. Local registration was checked with 1.1.2. Check the actual version before changing configuration.
Resolve a required upgrade with the user. Preserve existing configuration and services.

For direct delivery, select the actual messaging platform, chat and optional thread with the user. For assistant work, confirm the intended processing and result policy.
Use native conversation metadata or an exact reference the user retained.
This route delivers into a Hermes-connected messaging conversation. It does not inject input into arbitrary Hermes CLI/Desktop sessions.

Inspect the existing gateway and the selected platform adapter.
Use Hermes' native setup for missing prerequisites when that work is authorized.
The webhook gateway and destination adapter must remain running for delivery.
Closing a CLI window does not necessarily stop a separately running gateway.

**Continue when:** The selected conversation and native configuration owner are explicit.
Explain a missing native route instead of substituting a different receiving surface.

## 2. Connect the ordinary Jobber tools

Begin after the owner starts Jobber from [the terminal wizard](../../../README.md#get-started).
Check its actual service status and selected origin before registration.
Use that origin plus `/eve/v1/mcp`. An automatically selected port can change after restart.

Inspect any existing `mcp_servers.jobber` entry in the selected Hermes `config.yaml`.
For a saved MCP choice without an app, use the [manual guide](../../../docs/mcp.md#manual-registration) to prepare private access.
The separately approved operation stores the complete Basic header in that profile. Leave access pending if uncertain.
Preserve unrelated entries and settings. Set this entry's `url` to the current Jobber endpoint.
Set its `headers.Authorization` to `${JOBBER_MCP_AUTHORIZATION}`.

Preserve the credential value without displaying it in chat, logs or command arguments.
Hermes resolves `${VAR}` in MCP headers at connection time.
Its interactive Bearer-token prompt does not accept this Basic credential correctly.

When authorized, use `hermes -p NAME mcp test jobber` with the selected profile name in place of `NAME`.
Start a new session or use `/reload mcp` to load a changed entry.
Check the actual five conversation tools: `agent_start`, `agent_send`, `agent_get`, `agent_update`, and `agent_cancel`.

If requested, check the complete `skills/jobber/` folder including its references.
Use the selected Hermes home's `skills/` directory, or an intentional `skills.external_dirs` location.
Inspect an existing copy before replacement. Preserve unrelated skills.
Check the winning `jobber` skill through native listing and viewing.
Project, local, creation-directory and external copies have different precedence.
A project-only skill does not establish availability in a messaging conversation elsewhere.

**Continue when:** The ordinary connection and any requested skill are available, or their blocker is explicit.
These checks do not establish notification delivery or a model-driven conversation.

## 3. Choose a route

For delivery to Hermes on Jobber’s computer, check the selected Hermes profile and set `platforms.webhook.extra.host` to `127.0.0.1`. The [native listener](https://github.com/NousResearch/hermes-agent/blob/a6a705983d77be85fa50121eb5f7768f4f6c321d/gateway/platforms/webhook.py#L68-L84) defaults to all interfaces. Verify the effective port and prefix, usually `http://127.0.0.1:8644/webhooks/<route>` or `/p/<profile>/webhooks/<route>`. Keep the gateway running.

Use a separate stable route and dedicated signing secret for each purpose. Choose `signature: generic` and keep the clock synchronized. Jobber uses Standard Webhooks with a base64 `whsec_` key or an existing raw UTF-8 secret. Never share the signing key with the MCP connection. A health check cannot verify the route mode.

### Assistant processing

For requested work, configure a normal agent route with the host’s instructions and `{message}` in its prompt. Let Hermes choose the model, tools and skills. Omit `deliver_only`, cron, coalescing and event filters. A message-only request has event type `unknown`. Verify result routing explicitly. Without `deliver`, results default to the log.

Use [local assistant action setup](notifications.md#local-assistant-actions) with `kind` set to `hermes-action`. The receipt reports admission only. Verify processing and any output with the host. Continue to [recovery](#4-explain-receipts-and-recovery).

### Direct delivery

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
| `deliver_extra.thread_id` or `message_thread_id` | The fixed selected thread, when applicable |
| `mirror_to_session` | Optional. Enable only if the owner trusts external posting content in user-role history. |

Use a fixed chat/thread value rather than a payload template or mutable home-channel default.
Keep this route free of filters, scripts, extra skills, cron and coalescing.
It must deliver Jobber's complete authored text without another model pass.
Inspect the effective route, including any `extra` settings that override outer settings.

Have the user enter the route secret privately with `npm run setup -- --credential NAME` after adding the entry below. Replace `NAME` with its `secretEnv`.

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

Hermes records direct IDs before sending. Its bounded disk ledger survives restart. Agent routes deduplicate admission separately.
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
6. Inspect a real failed send, same-ID retry and gateway restart. Check the direct ledger separately from agent admission.
7. For an authorized action, match admission to the signed UUID and verify actual model use and any result in the intended chat.
8. Check missing mirror context and explicit stop using the selected native controls.

Record the actual version, profile, route, receipts, display and unresolved gaps.
A direct send alone does not qualify scheduled Jobber behavior.

## Contract references

- [Native webhooks](https://hermesagent.com/docs/user-guide/messaging/webhooks) cover route selection, direct delivery and admission.
- [Native MCP configuration](https://github.com/NousResearch/hermes-agent/blob/2e0157dd930767521e3f9ed1a7f61a7b59a0576d/website/docs/user-guide/features/mcp.md) owns headers, testing and reload.
- [Native skill locations](https://github.com/NousResearch/hermes-agent/blob/2e0157dd930767521e3f9ed1a7f61a7b59a0576d/website/docs/user-guide/features/skills.md#external-skill-directories) own lookup and precedence.
- [Implementation evidence](../../../notifications/HERMES.md) distinguishes observed checks, native source contracts and qualification gaps.

<a name="connect-a-trusted-assistant"></a>

# Connect your assistant

Jobber supports Hermes, OpenClaw, Claude Code, Codex, OpenCode and other compatible MCP and A2A clients.

## New installation

You can [ask your assistant for the install command](#get-help-installing-jobber). Select your assistant during [setup](channels.md#choose-connections). For unlisted assistants, select **Other MCP app** or **A2A app**.

## Already running Jobber?

Run [`jobber setup` or your saved command](terminal.md#return-from-any-folder). To add an assistant, choose **No** at the live check, then **Review or change settings → Change connections**. To finish a saved connection, approve the live check and select the assistant.

Selecting an assistant in setup grants no access by itself. Check the profile before you approve access. Only connect assistants you trust to read files and run commands under your account.

## Try it

Once connected, open a new conversation in your assistant and send this message.

> I'd like to start looking for jobs with Jobber. Help me get started.

Once Jobber replies, you can continue the conversation. To receive proactive updates, [set up and check a receiver](../skills/jobber-setup/references/notifications.md#assistant-receivers) separately.

[Connection details and checks](#connection-details-and-checks) · [Back to Jobber](../README.md)

## Connection details and checks

Jobber exposes its complete agent to trusted local callers. Each conversation has its own history. All callers use the same personal memory, tools, models and schedule controls.

1. Each client keeps its own registration. Every holder of the shared credential [acts as the same owner](https://eve.dev/docs/channels/mcp#invocation-ownership). They can [inspect the running agent](https://eve.dev/docs/channels/eve), use your local files and commands and act on a known conversation in the same protocol, including approvals.
2. If Jobber is stopped, choose **Review or change settings → Repair a saved connection or edit an account** and pick that connection before starting. Setup visits only apps you select during this run. This can contact your configured memory service. Look for the current address in [status](terminal.md#return-from-any-folder). [Adding an assistant alone](#setup-and-running-services) keeps Jobber running.
3. Check the profile before you approve [OpenClaw or Hermes](#prepare-private-access), [Claude Code](#private-claude-registration), [Codex or OpenCode](#codex-and-opencode). Choose whether to install the Jobber skill. Other MCP and A2A apps get directions for their own protocol and need a private way to supply HTTP Basic as `jobber-local`. Protect the entire header like the generated password in [`JOBBER_HOME/connection.json`](storage.md#paths-and-access). Keep both out of chats, command arguments, logs and shared files. Choose **Finish later** if your client cannot handle the credential privately.
4. Verify the connection in the selected host. A card or tool list verifies discovery only. Before submitting work, confirm the user wants the call and understands possible model and search charges.

| Connection | What to check |
| --- | --- |
| [MCP](https://eve.dev/docs/channels/mcp#configure-the-channel) | Use Streamable HTTP at `/eve/v1/mcp`. Discover `agent_start`, `agent_send`, `agent_get`, `agent_update` and `agent_cancel`. See the [caller skill](../skills/jobber/SKILL.md) for following a selected message. |
| [A2A 1.0](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/docs/channels/a2a.mdx#configure-the-channel) | Read `/.well-known/agent-card.json` without credentials. Verify its JSONRPC interface advertises A2A 1.0 at exactly the running local origin plus `/eve/v1/a2a` before sending Basic. Use [JSON-RPC 2.0](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/channels/a2a/json-rpc.ts) with `A2A-Version: 1.0`. The public, cacheable card includes skill descriptions. Keep them free of private details. Use [the A2A procedure](../skills/jobber/references/a2a.md) for tasks, questions and cancellation. |

**If you already have a saved MCP choice**, check its name. Older choices and [structured selections](../skills/jobber-setup/references/local-setup.md#create-personal-configuration) such as `mcp:work` without a selected app open the **Which instructions would you like?** menu for manual directions. Use **Change connections** to add an app by name for guided registration. Check any existing registration first. **Other MCP app** opens only the generic MCP instructions.

When setup reports **Jobber added**, the client has saved a registration. Check the optional skill separately. Open a new session in the intended app and send the [suggested first message](#try-it) when ready. The [server instructions](https://eve.dev/docs/channels/mcp#set-server-instructions) explain Jobber’s purpose and conversation tools even without the skill.

For manual registration or update delivery, follow the guides for [Claude Code](../skills/jobber-setup/references/claude-mcp.md), [Codex](../skills/jobber-setup/references/codex-mcp.md) or [OpenCode](../skills/jobber-setup/references/opencode-notifications.md). Use MCP for [OpenClaw](../skills/jobber-setup/references/openclaw.md) and [Hermes](../skills/jobber-setup/references/hermes-notifications.md) too. The [OpenClaw](https://github.com/openclaw/openclaw/blob/1cb84450d50ab14ed2bc8cdb3833eebf3a4d0da9/extensions/a2a/src/outbound.ts#L58-L96) and [Hermes](https://github.com/NousResearch/hermes-agent/blob/a6a705983d77be85fa50121eb5f7768f4f6c321d/plugins/platforms/a2a/tools.py#L49-L66) A2A clients reviewed use Bearer authentication. Other clients need verification of local access, Basic support and the selected protocol.

## Prepare private access

Select **OpenClaw** or **Hermes** and enter `default` or the actual profile ID. Leave it blank to finish later. Check the path against the intended assistant. A terminal, container and service can have different homes. Close other settings editors. Approving the connection lets setup prepare a private credential and register Jobber in that profile. You can include the skill or connect without it.

- **OpenClaw** shares access across the local Gateway profile. Setup uses [`mcp add` with `--no-probe`](https://github.com/openclaw/openclaw/blob/4c846a0888237bb5d255af8c4f21b62acf30b82e/docs/cli/mcp/registry.md#L57-L95) and explicitly sets [Streamable HTTP](https://github.com/openclaw/openclaw/blob/4c846a0888237bb5d255af8c4f21b62acf30b82e/docs/cli/mcp/transports.md#L77-L120). It checks [the active skill for the selected agent](https://github.com/openclaw/openclaw/blob/4c846a0888237bb5d255af8c4f21b62acf30b82e/docs/tools/skills.md#L32-L47) first. The default state can reuse a personal skill in `~/.agents/skills`. If OpenClaw confirms the skill is missing, setup uses [`skills install`](https://github.com/openclaw/openclaw/blob/4c846a0888237bb5d255af8c4f21b62acf30b82e/docs/cli/skills.md#L34-L44) for the default agent and checks `skills info` against that workspace. If the Gateway cannot verify private access, repair the client before retrying.
- **Hermes** saves the [JSON mapping](https://github.com/NousResearch/hermes-agent/blob/d8778557d325ba4ad5c7da02ec9717c7e7b72e66/hermes_cli/config.py#L2687-L2716) at `mcp_servers.jobber` through the selected profile’s [`config set`](https://github.com/NousResearch/hermes-agent/blob/d8778557d325ba4ad5c7da02ec9717c7e7b72e66/hermes_cli/config.py#L2973-L3010). This command has no [conditional creation flag](https://github.com/NousResearch/hermes-agent/blob/d8778557d325ba4ad5c7da02ec9717c7e7b72e66/hermes_cli/subcommands/config.py#L27-L36). Setup checks for conflicts before saving access. It preserves a literal top-level `mcp_servers.jobber` key because [Hermes prefers that key over the nested path](https://github.com/NousResearch/hermes-agent/blob/d8778557d325ba4ad5c7da02ec9717c7e7b72e66/hermes_cli/config.py#L650-L718). Avoid simultaneous edits. Check the [profile skill](https://hermesagent.com/docs/user-guide/features/skills#external-skill-directories) in your intended project because [project skills can take precedence](https://github.com/NousResearch/hermes-agent/blob/d8778557d325ba4ad5c7da02ec9717c7e7b72e66/agent/skill_utils.py#L474-L491). When `skills.create_dir` or `skills.external_dirs` might supply Jobber, check the intended copy with `hermes -p NAME skills list`. That [list](https://github.com/NousResearch/hermes-agent/blob/d8778557d325ba4ad5c7da02ec9717c7e7b72e66/hermes_cli/skills_hub.py#L1176-L1228) omits full source paths. Setup preserves these directories and avoids installing a local copy that would hide their skills.

Setup checks the saved server and credential after the client command. A match on return skips the write. An unfinished skill can be added separately. The assistant may need to reload its environment. Check the loaded tools in the intended session before relying on it.

### Manual registration

If setup confirms the server is absent after an attempted registration, follow the directions for the selected profile. For an older saved MCP connection without a selected app, choose the client guide and **Prepare access** for a local profile. That action saves only the credential and leaves registration to you.

| Client | Check the private destination | Register manually and verify |
| --- | --- | --- |
| OpenClaw | Compare the intended local Gateway state directory and [`config file --json`](https://github.com/openclaw/openclaw/blob/4c846a0888237bb5d255af8c4f21b62acf30b82e/docs/cli/config.md#L119-L123). Supply that config path. The profile’s [state directory](https://github.com/openclaw/openclaw/blob/4c846a0888237bb5d255af8c4f21b62acf30b82e/docs/help/environment.md#L8-L48) also owns its `.env`. Check higher priority process values. | Use the [native registry](https://docs.openclaw.ai/cli/mcp/registry#commands) in that profile with the literal reference and `--no-probe`. Confirm the private URL, reference and OAuth settings. With a running Gateway, inspect the loaded tools. With it stopped and the destination verified, use `mcp probe jobber --json`. |
| Hermes | Check the selected agent’s Path with [`hermes profile show NAME`](https://hermesagent.com/docs/reference/cli-commands#hermes-profile). Supply that home. Named profiles have separate `.env` files. Cloning can copy credentials. | Merge the guide’s entry into that agent’s `config.yaml`, keeping other entries. Use [header substitution](https://hermesagent.com/docs/reference/mcp-config-reference#environment-variable-references). The API key prompt adds Bearer. Confirm the exact URL and private reference before checking tools with `hermes -p NAME mcp test jobber`. |

Sharing this credential grants the same authority you have, including files and commands. Setup reads the existing Jobber password privately, prepares [HTTP Basic](https://www.rfc-editor.org/rfc/rfc7617#section-2) and stores the complete header in the shown profile’s `.env`. Use the literal `${JOBBER_MCP_AUTHORIZATION}` reference in registration. Processes can inherit this long-lived secret. Setup leaves your assistant running and does not invoke tools or subscribe to updates. A saved copy remains valid even if registration fails. Remove it separately in that profile. If the password changes, resolve the old value there before retrying.

If setup cannot confirm the profile or finds conflicting settings, leave access pending. Check the profile, file permissions and any higher priority environment values privately. After an interruption, check the selected file before retrying. A retry can reuse a matching assignment. Never share file contents or diagnostics.

### How setup protects the profile

[The helper](../scripts/assistant-profile.py) checks the owner, private access and file identity twice, including after approval. It uses [isolated Python](https://docs.python.org/3/using/cmdline.html#cmdoption-I) and [directory-relative operations](https://docs.python.org/3/library/os.html#dir-fd) on local POSIX files. A new file is written with owner-only permissions, flushed and [linked without replacement](https://man7.org/linux/man-pages/man2/link.2.html). A competing creator wins. A hard exit can leave a private temporary name. Preserve and inspect that profile privately before recovery.

OpenClaw 2026.12.22 [loads the profile environment](https://github.com/openclaw/openclaw/blob/4c846a0888237bb5d255af8c4f21b62acf30b82e/src/infra/dotenv.ts#L299-L308). We found no shared writer lock for arbitrary existing files. Setup leaves those files intact. [Immutable settings](https://github.com/openclaw/openclaw/blob/4c846a0888237bb5d255af8c4f21b62acf30b82e/docs/cli/config.md#L30-L50) also leave access pending.

Hermes 1.1.2 has explicit [profile identity](https://github.com/NousResearch/hermes-agent/blob/d8778557d325ba4ad5c7da02ec9717c7e7b72e66/hermes_constants.py#L468-L526), [managed installations](https://github.com/NousResearch/hermes-agent/blob/d8778557d325ba4ad5c7da02ec9717c7e7b72e66/hermes_constants.py#L1144-L1166) and [administrator scope](https://github.com/NousResearch/hermes-agent/blob/d8778557d325ba4ad5c7da02ec9717c7e7b72e66/hermes_cli/managed_scope.py#L54-L80). Setup checks for [remote profiles and aliases](https://github.com/NousResearch/hermes-agent/blob/d8778557d325ba4ad5c7da02ec9717c7e7b72e66/hermes_cli/profiles_run_elsewhere.py#L248-L294) before opening the profile’s environment. It keeps [non-file backends](https://github.com/NousResearch/hermes-agent/blob/d8778557d325ba4ad5c7da02ec9717c7e7b72e66/hermes_cli/config_backend_selection.py#L15-L25) pending.

For private unmanaged profiles, setup uses [safe YAML loading](https://pyyaml.org/wiki/PyYAMLDocumentation#loading-yaml) and the [same dotenv reader](https://github.com/NousResearch/hermes-agent/blob/d8778557d325ba4ad5c7da02ec9717c7e7b72e66/hermes_cli/dotenv_parser.py#L38-L47) with [interpolation disabled](https://saurabh-kumar.com/python-dotenv/reference/#dotenv.dotenv_values). These libraries came with the tested Hindsight Python environment. If unavailable, leave handoff pending. Setup follows the native [config then environment lock order](https://github.com/NousResearch/hermes-agent/blob/d8778557d325ba4ad5c7da02ec9717c7e7b72e66/hermes_cli/config_backend.py#L251-L272) on [companion paths](https://github.com/NousResearch/hermes-agent/blob/d8778557d325ba4ad5c7da02ec9717c7e7b72e66/hermes_cli/auth_store_paths.py#L34-L52) with [exclusive nonblocking file locks](https://github.com/NousResearch/hermes-agent/blob/d8778557d325ba4ad5c7da02ec9717c7e7b72e66/hermes_cli/auth.py#L575-L584). It preserves existing bytes, [appends only an absent key](https://github.com/NousResearch/hermes-agent/blob/d8778557d325ba4ad5c7da02ec9717c7e7b72e66/hermes_cli/config.py#L2290-L2328), then uses [same-directory atomic replacement](https://github.com/NousResearch/hermes-agent/blob/d8778557d325ba4ad5c7da02ec9717c7e7b72e66/hermes_cli/config.py#L2171-L2205). Close unrelated editors first. Advisory locks protect only cooperating writers.

The [managed terminal checks](../tests/wizard-pty.py) exercised private registration in named profiles for both clients. Reopening setup preserved server settings, credentials, the installed skill and Jobber’s running services. Separate checks covered credential preparation in default profiles. A saved entry cannot establish which values a running service inherited, tool availability, a conversation or delivery.

## Codex and OpenCode

Choose **Connect and add the Jobber skill** or **Connect without the skill**. Close other settings editors first. Check the displayed user profile. Access applies across projects that permit the server. [Codex project settings](https://learn.chatgpt.com/docs/config-file/config-basic#configuration-precedence), [OpenCode projects](https://opencode.ai/docs/mcp-servers/#config) and policy may still take precedence. If a setting differs, keep your original entry and check it privately.

- **Codex** stores the complete [HTTP authorization header](https://learn.chatgpt.com/docs/extend/mcp#streamable-http-servers) in its private user `config.toml`. The tested CLI 0.144.3 [app-server](https://learn.chatgpt.com/docs/app-server#initialization) accepts a single [version-checked write](https://github.com/openai/codex/blob/78ad6e6bfd1d3b6a209acd3ef82172a96b25179c/codex-rs/app-server-protocol/src/protocol/v2/config.rs#L770-L782). Setup compares the user and effective server through a private pipe. Check `/mcp` in the intended project. The [personal skill](https://learn.chatgpt.com/docs/build-skills#where-codex-loads-local-skills) in `~/.agents/skills/jobber` is shared with other apps.
- **OpenCode** stores the header in `jobber.auth` beside its private user `opencode.json`. Its [remote MCP server](https://opencode.ai/docs/mcp-servers/#remote) uses a [relative file reference](https://opencode.ai/docs/config/#files) with OAuth disabled. The 2.7.0 [add command](https://github.com/anomalyco/opencode/blob/0bca64a044e2313bc4120aabb9b7eef995dcee1c/packages/cli/src/commands/commands.ts#L265-L287) can replace an existing entry and lacks an OAuth-off switch. Setup creates a fresh file or updates unambiguous private JSON whose original formatting it can preserve. A [legacy entry](https://github.com/anomalyco/opencode/blob/0bca64a044e2313bc4120aabb9b7eef995dcee1c/packages/core/src/config/normalize.ts#L291-L321) named `servers` can occupy that same path. Setup leaves it untouched. Handle JSONC, custom configuration paths and competing edits in your private editor. Check `/mcps` in the intended project. Setup reuses an existing matching [personal skill](https://opencode.ai/docs/skills/#precedence) before adding one in the OpenCode profile.

Both clients can retain a copied credential after interruption. On return, select the same app to check it. A saved registration and a matching skill in the [terminal exercise](../tests/wizard-pty.py) do not prove live tool access, conversation or delivery.

## Repair or remove one connection

- **After restart**, check status before reconnecting. Port `0` selects an available port. A previous port can belong to another service. Refresh each affected host entry privately, reload its connection and rediscover the card or tools. Reuse the original conversation references on the same release and installation. After an [upgrade](storage.md#upgrading-eve), start a new conversation if the old release is unavailable, even if the conflict is marked retryable. Never replay an uncertain MCP submission just because the transport closed.
- **In setup**, repair or explicitly remove only the intended connection. Saving an assistant selection or removing it leaves running services and existing client access intact. To disconnect a host, disable or remove the matching entry in that host’s own scope. Preserve unrelated entries and recheck the remaining clients. Copies of the owner password stay valid.
- **For updates**, [withdraw the exact receiver separately](../skills/jobber-setup/references/notifications.md). Calling Jobber grants no proactive destination. A2A push is unavailable.

## Follow a message through MCP

```mermaid
flowchart LR
  C[Trusted assistant] -->|Five MCP tools| E[Eve MCP channel]
  E -->|Owned invocation and delivery| J[Complete Jobber agent]
  J -->|Selected turn state and result| E
  E --> C
```

Eve 1.27.0 supplies start, get, update and cancel. The [maintained MCP patch](../patches/MCP.md) adds ordinary follow-ups and selected reads. Use update for pending answers.

## Get help installing Jobber

You can ask an assistant for the setup command without giving it access to Jobber or your accounts. Paste this request into your assistant.

> Read the README at https://github.com/agent-data/jobber/tree/codex/apt584-preview and give me one command to install or resume Jobber on the computer I’ll keep running. Ask about my operating system and existing copy if needed. I’ll run it and enter secrets in my own terminal.

## Guidance ownership

In a checkout, invoke `/jobber-setup` in Claude Code or `$jobber-setup` in Codex. The [Claude Code project directory](https://code.claude.com/docs/en/skills#choose-where-skills-load) and [Codex repository directory](https://learn.chatgpt.com/docs/build-skills#where-codex-loads-local-skills) link to [one handoff](../skills/jobber-setup/SKILL.md). Each client can list the [same description](https://agentskills.io/specification#frontmatter) without a personal install. A listing cannot guarantee automatic invocation. If your checkout [doesn’t preserve links](https://github.com/git/git/blob/v2.39.5/Documentation/config/core.txt#L221-L231) or you only have a URL, use the [setup request](#get-help-installing-jobber).

| Material | Responsibility |
| --- | --- |
| Jobber's `agent/instructions.md` | Stable purpose, judgment, and behavior |
| Discovered MCP descriptions and schemas | Exact operation arguments, results, and constraints |
| External `skills/jobber/` | Delegation and conversation coordination |
| External `skills/jobber-setup/` | Wizard handoff and references for individual clients |
| [Jobber’s runtime skills](https://eve.dev/docs/skills) in [`agent/skills/`](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/discover/skills.ts#L50-L72) | Its own preference, research, and ongoing-search procedures |

The caller uses returned `invocationId` and `deliveryId` values to follow selected work. Its normal conversation context retains these references. No additional registry or transcript store is introduced. A selected read follows the associated turn, including its eventual result after pending input. Several deliveries can share that turn.

Follow the connected schemas rather than copying a fixed schema into a client prompt. A client can prefix tool names. A read without a delivery selector follows the latest state. Unknown or lost references do not enable conversation discovery. A new conversation is an explicit choice.

## Notification guidance boundary

The caller's [received-update procedure](../skills/jobber/references/received-updates.md) separates Jobber content from human instructions. It retains original-message identity and uses actual MCP references for follow-up. An originating scheduled Eve session is provenance, not an owned MCP invocation.

The [notification setup procedure](../skills/jobber-setup/references/notifications.md) owns destination selection and operating requirements. The [notification module contract](../notifications/README.md) owns persistence, recipient binding, recovery, and their observed evidence. Codex-specific configuration and storage contracts remain in its focused reference. Codex registration requires an available native configuration interface. Keep the header and configuration private.

Runtime guidance retains Jobber's qualitative judgment. Continuing hiring intent supports an adaptive next check. Independent Eve sessions own scheduled work. Evidence saves and next-check decisions precede the terminal notification or quiet action. Ordinary foreground replies remain in their conversation.

A caller’s “send it here” needs an identified, authorized receiver. An MCP invocation or A2A context alone cannot supply it. Match the intended chat to a specific receiver or ask the owner to finish setup. With [Events](../notifications/EVENTS.md), use a dedicated command per chat. Anyone subscribing with the same command shares its updates. Check [direct display and assistant actions](../skills/jobber-setup/references/notifications.md#local-assistant-actions) separately. An action can run a model and may have no output chat.

## Setup and running services

[Eve discovers channels by file](https://eve.dev/docs/channels#where-channels-live). The [MCP](../agent/channels/mcp.ts) and [A2A](../agent/channels/a2a.ts) endpoints already serve multiple clients. The [build projection](../models/settings.mjs) keeps configured phone accounts, terminal update permissions and notification receivers. An empty list turns off terminal updates. An unanswered phone choice has no running receiver. Adding a caller alone changes neither the build nor the matching launch credentials. [Status](../scripts/runtime.mjs) combines saved assistant choices with launched phones and terminal permissions. A saved choice grants no access, and removing one leaves independent delivery references intact.

Before the wizard shares access, it checks the exact saved target and the [owned instance](storage.md#timezone-independent-process-ownership), including its launch time and loopback origin. The [shared access check](../scripts/assistant-access.mjs) uses the [MCP client](https://ts.sdk.modelcontextprotocol.io/v2/clients/connect) to [list tools](https://modelcontextprotocol.io/specification/2025-11-25/server/tools#listing-tools) with private HTTP Basic and redirects disabled. It reuses that observation within a visit only while the instance, address and credential still match. **Refresh Jobber’s address and status** always requests fresh discovery. If the launch changed, reopen setup and check live services. This verifies Jobber’s five tools independently of a client’s permission settings. The [Eve 1.27 channel](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/channels/mcp/index.ts) puts the [custom purpose before native instructions](https://eve.dev/docs/channels/mcp#set-server-instructions). [Build checks](../tests/assistant-setup.test.mjs) and the [managed operation](../tests/local-operation.mjs) cover these boundaries.

## Private Claude registration

Run setup outside a Claude Code session with Claude Code 2.1.327 or later on your path. Choose **Claude Code**, check the user settings path and mark **Connect and add the Jobber skill** or **Connect without the skill** with Space. Press Enter to confirm. All Claude Code projects using this profile can call Jobber. Claude stores a copy of your owner credential in its configuration and can keep backups. A [project or local entry can take precedence](https://code.claude.com/docs/en/mcp#scope-hierarchy-and-precedence). Open a new session in the intended project and check the effective server privately if the tools are missing.

If interrupted, reopen setup for the same installation and select Claude Code in the live check. Setup compares only the Jobber entry in the selected [user configuration](https://code.claude.com/docs/en/claude-directory#directory-locations) against the current URL and credential. A match skips registration. **Continue without the skill** clears the skill request. **Finish later** retains it. A changed or unreadable entry needs private review. A [dynamic header helper](https://code.claude.com/docs/en/mcp#use-dynamic-headers-for-custom-authentication) can override the saved credential. Setup leaves that entry unverified and never runs the helper. Avoid retrying an [unconfirmed save](https://code.claude.com/docs/en/errors#mcp-server-may-not-have-been-saved-or-removed) until you know what was saved.

The [registration adapter](../scripts/claude-registration.mjs) uses [the launching environment](https://code.claude.com/docs/en/env-vars#precedence), excluding Jobber’s loaded secrets. Claude Code 2.1.358 used `~/.claude.json` by default and `$CLAUDE_CONFIG_DIR/.claude.json` with an explicit directory, even when that directory was `~/.claude`. The client owns writes. [Node’s private pipes and close event](https://nodejs.org/download/release/v24.12.0/docs/api/child_process.html#event-close) keep credentials out of arguments and diagnostics. A signal can arrive after the client saved. Only selected recovery reads the file in memory because a named client query can contact a different effective server or [redact headers](https://github.com/anthropics/claude-code/blob/893f3ddb7d81e4f69d56404760e73ce9845cf182/CHANGELOG.md#L57-L59). Replace this read if Claude provides an offline comparison scoped to the selected user.

The optional [personal skill](https://code.claude.com/docs/en/skills#choose-where-skills-load) contains instructions only. Other apps that read Claude skills may use them. The [installer](../scripts/caller-skill.mjs) reuses an exact match or reserves a new directory and [copies files exclusively](https://nodejs.org/docs/latest-v24.x/api/fs.html#fscopyfilesyncsrc-dest-mode), publishing SKILL.md last. A copy survives moving the checkout but does not track later edits. An interrupted copy can be incomplete. Setup preserves it for inspection along with any local edits. With registration confirmed, choose **Check again**, **Continue without the skill** or **Finish later**. The [same choices](../scripts/client-setup.mjs) apply to edited skills in the other supported assistants. The [terminal exercises](../tests/wizard-pty.py) cover startup failure, adding a client while running and recovery after a native save. These checks do not establish Claude session visibility, a conversation or delivery.

### Standalone registration helper

`npm run setup:claude` composes one native HTTP entry from the existing `runtime.json` and `connection.json`. It invokes `claude mcp add-json --scope user jobber -` with serialized JSON on stdin. It does not load `.env`, edit application settings, or install a skill. Check service readiness through the launcher before registration.

Claude owns persistence and duplicate-name handling. A duplicate fails without replacement, so the helper cannot overwrite an existing entry or unrelated configuration. Use the [private repair procedure](../skills/jobber-setup/references/claude-mcp.md#2-register-the-private-connection) for an intentional replacement.

Static private headers keep setup to one operation. They duplicate the generated credential into Claude's private configuration and backups. A changed origin or credential requires updating that entry. Claude's supported `headersHelper` could refresh headers on connection, but it adds an executable and per-connection process. The current launcher contract does not require that extra mechanism. Native environment expansion also requires a credential variable in the client's environment, which Jobber's launcher does not export.

The helper checks for a ready launcher record, parses its [local origin](https://nodejs.org/download/release/v26.14.0/docs/api/url.html#urlparseinput-base) and verifies [Eve process ownership](storage.md#timezone-independent-process-ownership) before reading the password. It also checks the recorded application and private home. Before invoking Claude it requires [authenticated discovery](#setup-and-running-services) on that instance. The service can still stop after the check. It passes an argument array without a shell. JSON serialization handles the entry, and native UTF-8/Base64 encoding matches the existing launcher. If the receipt or credential cannot be read, the helper reports that it could not verify Jobber. Check the selected home and run status privately. The helper suppresses file contents and transport errors. Native nonzero exits remain failures.

For R runtime-record bytes, K credential bytes, and C existing client-config bytes, composition takes O(R + K) time and memory. Text, parsed objects, and serialized input overlap briefly. Claude additionally reads and writes its own configuration, with cost dependent on C and native backup behavior. One process identity check and one MCP discovery precede a single Claude command. The helper adds no polling or recurring process. Discovery lists tools without calling them or starting a model workload.

Contracts: [Claude stdin registration](https://code.claude.com/docs/en/mcp#add-mcp-servers-from-json-configuration), [scopes](https://code.claude.com/docs/en/mcp#mcp-installation-scopes), [dynamic headers](https://code.claude.com/docs/en/mcp#use-dynamic-headers-for-custom-authentication), [Node process creation](https://nodejs.org/download/release/v24.12.0/docs/api/child_process.html#child_processspawncommand-args-options), [file reads](https://nodejs.org/docs/latest-v24.x/api/fs.html#fsreadfilesyncpath-options), and [Buffer encoding](https://nodejs.org/docs/latest-v24.x/api/buffer.html#static-method-bufferfromstring-encoding), and [URL resolution](https://nodejs.org/download/release/v24.12.0/docs/api/url.html#new-urlinput-base). The Node APIs used here apply to the package's Node 24-or-later requirement.

## Verify local behavior

In the [isolated contributor checkout](../CONTRIBUTING.md#run-the-local-checks) after building, set `PROBE_DIRECTORY` to a private temporary directory and run `node --test tests/trusted-callers.mjs`. This check starts Eve twice on loopback with schedules and memory off. It uses [two MCP clients](https://ts.sdk.modelcontextprotocol.io/v2/clients/connect) and A2A requests. An [Eve hook](https://eve.dev/docs/guides/hooks#cancel-the-running-turn-from-a-hook) cancels each turn before inference.

The check recovered an earlier selected MCP turn after a follow-up on a new port. Repeating an A2A message with its original ID recovered the same task. A new message continued that context as a second task. These observations cover settled turns. Test live answers, approvals, sign-in and actual host removal separately with permission.

For the built service, [the managed restart check](../CONTRIBUTING.md#check-a-managed-restart) uses the [MCP client](https://ts.sdk.modelcontextprotocol.io/v2/clients/connect) to [list tools](https://modelcontextprotocol.io/specification/2025-11-25/server/tools#listing-tools) and reads the [Eve 1.27 Agent Card](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/channels/a2a/agent-card.ts#L65-L90). It checks every selected name against live status and queries each shared interface once per launch. A local restart recovered both interfaces at the new address while caller delivery stayed `not established`. This checks discovery without registering a host or requesting inference.

## Caller skill and limits

The caller skill uses portable [Agent Skills frontmatter and relative references](https://agentskills.io/specification). Claude's [native personal-skill mechanism](https://code.claude.com/docs/en/skills#choose-where-skills-load) supports a complete directory or a directory symlink. The skill permits relevant model invocation and explicit `/jobber` invocation. Other clients require their own supported installation and authenticated journey before a compatibility claim.

On December 9, 2026, Claude Code 2.1.341 passed isolated configuration-only checks. Native stdin registration saved the exact HTTP entry. A duplicate exited with status 1 and preserved the original. An unrelated entry remained unchanged. Success and duplicate-error output contained neither the clearly nonsecret test credential nor its Basic header.

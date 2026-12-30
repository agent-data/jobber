# Use Jobber through MCP or A2A

Jobber exposes its complete agent to trusted local callers. Each conversation has its own history. All callers use the same personal memory, tools, models and schedule controls.

## Connect a trusted assistant

1. In [setup](channels.md#choose-connections), choose each app by name. Use **Other MCP app** for an unlisted MCP client. Helping with setup grants no access. Every holder of the shared credential [acts as the same owner](https://eve.dev/docs/channels/mcp#invocation-ownership). They can [inspect the running agent](https://eve.dev/docs/channels/eve), use your local files and commands and act on a known conversation in the same protocol, including approvals.
2. To add a client while Jobber runs, choose **No** at the live check, then **Review or change settings → Change connections**. To finish a saved connection while Jobber runs, approve the live check and choose its name. If Jobber is stopped, choose **Review or change settings → Repair a saved connection or edit an account** and pick that connection before starting. Setup visits only apps you select during this run. This can contact your configured memory service. Look for the current address in [status](terminal.md#return-from-any-folder). Each host keeps its own registration.
3. Follow the guide for your local client. OpenClaw and Hermes can [prepare private access](#prepare-private-access) before you register. Other clients need a private way to supply HTTP Basic as `jobber-local`. Protect the entire header like the generated password in [`JOBBER_HOME/connection.json`](storage.md#paths-and-access). Keep both out of chats, command arguments, logs and shared files. Choose **Finish later** if your client cannot handle the credential privately.
4. Verify the connection in the selected host. A card or tool list verifies discovery only. Before submitting work, confirm the user wants the call and understands possible model and search charges.

| Connection | What to check |
| --- | --- |
| [MCP](https://eve.dev/docs/channels/mcp#configure-the-channel) | Use Streamable HTTP at `/eve/v1/mcp`. Discover `agent_start`, `agent_send`, `agent_get`, `agent_update` and `agent_cancel`. See the [caller skill](../skills/jobber/SKILL.md) for following a selected message. |
| [A2A 1.0](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/docs/channels/a2a.mdx#configure-the-channel) | Read `/.well-known/agent-card.json` without credentials. Verify its JSONRPC interface advertises exactly the running local origin plus `/eve/v1/a2a` before sending Basic. The public, cacheable card includes skill descriptions. Keep them free of private details. Use [the A2A procedure](../skills/jobber/references/a2a.md) for tasks, questions and cancellation. |

Follow the MCP guides for [Claude Code](../skills/jobber-setup/references/claude-mcp.md), [Codex](../skills/jobber-setup/references/codex-mcp.md) or [OpenCode](../skills/jobber-setup/references/opencode-notifications.md). Use MCP for [OpenClaw](../skills/jobber-setup/references/openclaw.md) and [Hermes](../skills/jobber-setup/references/hermes-notifications.md) too. The [OpenClaw](https://github.com/openclaw/openclaw/blob/1cb84450d50ab14ed2bc8cdb3833eebf3a4d0da9/extensions/a2a/src/outbound.ts#L58-L96) and [Hermes](https://github.com/NousResearch/hermes-agent/blob/a6a705983d77be85fa50121eb5f7768f4f6c321d/plugins/platforms/a2a/tools.py#L49-L66) A2A clients reviewed use Bearer authentication. Other clients need verification of local access, Basic support and the selected protocol.

## Prepare private access

Choose **Prepare access for a local profile** in the OpenClaw or Hermes guide. On the computer running Jobber, check the profile in the intended assistant environment. Use the actual profile ID and path. A shell and a separate service or container may have different homes. Keep the client stopped or use a fresh process to pick up the new credential.

| Client | Check the private destination | Register and verify separately |
| --- | --- | --- |
| OpenClaw | Compare the intended local Gateway state directory and [`config file --json`](https://github.com/openclaw/openclaw/blob/4c846a0888237bb5d255af8c4f21b62acf30b82e/docs/cli/config.md#L119-L123). Supply that config path. The profile’s [state directory](https://github.com/openclaw/openclaw/blob/4c846a0888237bb5d255af8c4f21b62acf30b82e/docs/help/environment.md#L8-L48) also owns its `.env`. Check higher priority process values. | Use the [native registry](https://docs.openclaw.ai/cli/mcp/registry#commands) in that profile with the literal reference and `--no-probe`. Resolve any OAuth override. Check status. With a running Gateway, inspect the loaded tools. With it stopped, use `mcp probe jobber --json`. |
| Hermes | Check the selected agent’s Path with [`hermes profile show NAME`](https://hermesagent.com/docs/reference/cli-commands#hermes-profile). Supply that home. Named profiles have separate `.env` files. Cloning can copy credentials. | Merge the guide’s entry into that agent’s `config.yaml`, keeping other entries. Use [header substitution](https://hermesagent.com/docs/reference/mcp-config-reference#environment-variable-references). The API key prompt adds Bearer. Use `hermes -p NAME mcp test jobber` to check tools. |

**Save credential for this profile** grants the same authority you have, including files and commands. Setup reads the existing Jobber password privately, prepares [HTTP Basic](https://www.rfc-editor.org/rfc/rfc7617#section-2) and stores the complete header in the shown profile’s `.env`. Use the literal `${JOBBER_MCP_AUTHORIZATION}` reference in registration. Processes can inherit this long-lived secret. Jobber does not restart the client, add a server, invoke tools or subscribe to updates. A saved copy remains valid even if registration fails. Remove it separately in that profile. If the password changes, resolve the old value there before retrying.

If setup cannot confirm the profile or finds conflicting settings, leave access pending. Check the profile, file permissions and any higher priority environment values privately. After an interruption, check the selected file before retrying. A retry can reuse a matching assignment. Never share file contents or diagnostics.

### How setup protects the profile

[The helper](../scripts/assistant-profile.py) checks the owner, private access and file identity twice, including after approval. It uses [isolated Python](https://docs.python.org/3/using/cmdline.html#cmdoption-I) and [directory-relative operations](https://docs.python.org/3/library/os.html#dir-fd) on local POSIX files. A new file is written with owner-only permissions, flushed and [linked without replacement](https://man7.org/linux/man-pages/man2/link.2.html). A competing creator wins. A hard exit can leave a private temporary name. Preserve and inspect that profile privately before recovery.

OpenClaw 2026.12.22 [loads the profile environment](https://github.com/openclaw/openclaw/blob/4c846a0888237bb5d255af8c4f21b62acf30b82e/src/infra/dotenv.ts#L299-L308). We found no shared writer lock for arbitrary existing files. Setup leaves those files intact. [Immutable settings](https://github.com/openclaw/openclaw/blob/4c846a0888237bb5d255af8c4f21b62acf30b82e/docs/cli/config.md#L30-L50) also leave access pending.

Hermes 1.1.2 has explicit [profile identity](https://github.com/NousResearch/hermes-agent/blob/d8778557d325ba4ad5c7da02ec9717c7e7b72e66/hermes_constants.py#L468-L526), [managed installations](https://github.com/NousResearch/hermes-agent/blob/d8778557d325ba4ad5c7da02ec9717c7e7b72e66/hermes_constants.py#L1144-L1166) and [administrator scope](https://github.com/NousResearch/hermes-agent/blob/d8778557d325ba4ad5c7da02ec9717c7e7b72e66/hermes_cli/managed_scope.py#L54-L80). Setup checks for [remote profiles and aliases](https://github.com/NousResearch/hermes-agent/blob/d8778557d325ba4ad5c7da02ec9717c7e7b72e66/hermes_cli/profiles_run_elsewhere.py#L248-L294) before opening the profile’s environment. It keeps [non-file backends](https://github.com/NousResearch/hermes-agent/blob/d8778557d325ba4ad5c7da02ec9717c7e7b72e66/hermes_cli/config_backend_selection.py#L15-L25) pending.

For private unmanaged profiles, setup uses [safe YAML loading](https://pyyaml.org/wiki/PyYAMLDocumentation#loading-yaml) and the [same dotenv reader](https://github.com/NousResearch/hermes-agent/blob/d8778557d325ba4ad5c7da02ec9717c7e7b72e66/hermes_cli/dotenv_parser.py#L38-L47) with [interpolation disabled](https://saurabh-kumar.com/python-dotenv/reference/#dotenv.dotenv_values). These libraries came with the tested Hindsight Python environment. If unavailable, leave handoff pending. Setup follows the native [config then environment lock order](https://github.com/NousResearch/hermes-agent/blob/d8778557d325ba4ad5c7da02ec9717c7e7b72e66/hermes_cli/config_backend.py#L251-L272) on [companion paths](https://github.com/NousResearch/hermes-agent/blob/d8778557d325ba4ad5c7da02ec9717c7e7b72e66/hermes_cli/auth_store_paths.py#L34-L52) with [exclusive nonblocking file locks](https://github.com/NousResearch/hermes-agent/blob/d8778557d325ba4ad5c7da02ec9717c7e7b72e66/hermes_cli/auth.py#L575-L584). It preserves existing bytes, [appends only an absent key](https://github.com/NousResearch/hermes-agent/blob/d8778557d325ba4ad5c7da02ec9717c7e7b72e66/hermes_cli/config.py#L2290-L2328), then uses [same-directory atomic replacement](https://github.com/NousResearch/hermes-agent/blob/d8778557d325ba4ad5c7da02ec9717c7e7b72e66/hermes_cli/config.py#L2171-L2205). Close unrelated editors first. Advisory locks protect only cooperating writers.

The [managed wizard check](../tests/wizard-pty.py) follows the client guides and refreshes the actual endpoint. Separate isolated default and named profiles for both releases loaded the saved credential and preserved it on retry. These checks did not register a client, prove which values a running service inherited, or verify a conversation or update.

## Codex and OpenCode

Choose **Connect and add the Jobber skill** or **Connect without the skill**. Close other settings editors first. Check the displayed user profile. Access applies across projects that permit the server. Project settings and policy may still take precedence. If a setting differs, keep your original entry and check it privately.

- **Codex** stores the complete [HTTP authorization header](https://learn.chatgpt.com/docs/extend/mcp#streamable-http-servers) in its private user `config.toml`. The tested CLI 0.144.3 [app-server](https://learn.chatgpt.com/docs/app-server#initialization) accepts a single [version-checked write](https://github.com/openai/codex/blob/78ad6e6bfd1d3b6a209acd3ef82172a96b25179c/codex-rs/app-server-protocol/src/protocol/v2/config.rs#L714-L725). Setup compares the user and effective server through a private pipe. Check `/mcp` in the intended project. The [personal skill](https://learn.chatgpt.com/docs/build-skills#where-codex-loads-local-skills) in `~/.agents/skills/jobber` is shared with other apps.
- **OpenCode** stores the header in `jobber.auth` beside its private user `opencode.json`. Its [remote MCP server](https://opencode.ai/docs/mcp-servers/#remote) uses a [relative file reference](https://opencode.ai/docs/config/#files) with OAuth disabled. The 2.7.0 [add command](https://github.com/anomalyco/opencode/blob/0bca64a044e2313bc4120aabb9b7eef995dcee1c/packages/cli/src/commands/commands.ts#L251-L280) can replace an existing entry and lacks an OAuth-off switch. Setup creates a fresh file or updates unambiguous private JSON whose original formatting it can preserve. Leave JSONC, custom configuration paths and competing edits to your private editor. Check `/mcps` in the intended project. Setup reuses an existing matching [personal skill](https://opencode.ai/docs/skills/#precedence) before adding one in the OpenCode profile.

Both clients can retain a copied credential after interruption. On return, select the same app to check it. A saved registration and a matching skill in the [terminal exercise](../tests/wizard-pty.py) do not prove live tool access, conversation or delivery.

## Repair or remove one connection

- **After restart**, check status before reconnecting. Port `0` selects an available port. A previous port can belong to another service. Refresh each affected host entry privately, reload its connection and rediscover the card or tools. Reuse the original conversation references on the same release and installation. After an [upgrade](storage.md#upgrading-eve), start a new conversation if the old release is unavailable, even if the conflict is marked retryable. Never replay an uncertain MCP submission just because the transport closed.
- **In setup**, repair or explicitly remove only the intended connection. Saving an assistant selection or removing it leaves running services and existing client access intact. To disconnect a host, disable or remove the matching entry in that host’s own scope. Preserve unrelated entries and recheck the remaining clients. Copies of the owner password stay valid.
- **For updates**, [withdraw the exact receiver separately](../skills/jobber-setup/references/notifications.md). Calling Jobber grants no proactive destination. A2A push is unavailable.

## Follow a message through MCP

```mermaid
flowchart LR
  C[Caller with Jobber skill] -->|Five MCP tools| E[Eve MCP channel]
  E -->|Owned invocation and delivery| J[Complete Jobber agent]
  J -->|Selected turn state and result| E
  E --> C
```

Eve 1.27.0 supplies start, get, update and cancel. The [maintained MCP patch](../patches/MCP.md) adds ordinary follow-ups and selected reads. Use update for pending answers.

## Guidance ownership

In a checkout, invoke `/jobber-setup` in Claude Code or `$jobber-setup` in Codex. The [Claude Code project directory](https://code.claude.com/docs/en/skills#choose-where-skills-load) and [Codex repository directory](https://learn.chatgpt.com/docs/build-skills#where-codex-loads-local-skills) link to [one handoff](../skills/jobber-setup/SKILL.md). Each client can list the [same description](https://agentskills.io/specification#frontmatter) without a personal install. A listing cannot guarantee automatic invocation. If your checkout [doesn’t preserve links](https://github.com/git/git/blob/v2.39.5/Documentation/config/core.txt#L221-L231) or you only have a URL, use the [README request](../README.md#get-started).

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

Before the wizard shares access, it checks the exact saved target and the [owned instance](storage.md#timezone-independent-process-ownership), including its launch time and loopback origin. The [setup check](../scripts/setup-assistant.mjs) uses the [MCP client](https://ts.sdk.modelcontextprotocol.io/v2/clients/connect) to [list tools](https://modelcontextprotocol.io/specification/2025-11-25/server/tools#listing-tools) with private HTTP Basic and redirects disabled. It reuses that observation within a visit only while the instance, address and credential still match. This verifies Jobber’s five tools independently of a client’s permission settings. The [Eve 1.27 channel](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/channels/mcp/index.ts) puts the [custom purpose before native instructions](https://eve.dev/docs/channels/mcp#set-server-instructions). [Build checks](../tests/assistant-setup.test.mjs) and the [managed operation](../tests/local-operation.mjs) cover these boundaries.

## Private Claude registration

Run setup outside a Claude Code session with Claude Code 2.1.327 or later on your path. Choose **Claude Code**, check the user settings path and mark **Connect and add the Jobber skill** or **Connect without the skill** with Space. Press Enter to confirm. All Claude Code projects using this profile can call Jobber. Claude stores a copy of your owner credential in its configuration and can keep backups. A [project or local entry can take precedence](https://code.claude.com/docs/en/mcp#scope-hierarchy-and-precedence). Open a new session in the intended project and check the effective server privately if the tools are missing.

If interrupted, reopen setup for the same installation and select Claude Code in the live check. Setup compares only the Jobber entry in the selected [user configuration](https://code.claude.com/docs/en/claude-directory#directory-locations) against the current URL and credential. A match skips registration. **Continue without the skill** clears the skill request. **Finish later** retains it. A changed or unreadable entry needs private review. Avoid retrying an [unconfirmed save](https://code.claude.com/docs/en/errors#mcp-server-may-not-have-been-saved-or-removed) until you know what was saved.

The [registration adapter](../scripts/claude-registration.mjs) uses [the launching environment](https://code.claude.com/docs/en/env-vars#precedence), excluding Jobber’s loaded secrets. Claude Code 2.1.358 used `~/.claude.json` by default and `$CLAUDE_CONFIG_DIR/.claude.json` with an explicit directory, even when that directory was `~/.claude`. The client owns writes. [Node’s private pipes and close event](https://nodejs.org/download/release/v24.12.0/docs/api/child_process.html#event-close) keep credentials out of arguments and diagnostics. A signal can arrive after the client saved. Only selected recovery reads the file in memory because a named client query can contact a different effective server or [redact headers](https://github.com/anthropics/claude-code/blob/893f3ddb7d81e4f69d56404760e73ce9845cf182/CHANGELOG.md#L57-L59). Replace this read if Claude provides an offline comparison scoped to the selected user.

The optional [personal skill](https://code.claude.com/docs/en/skills#choose-where-skills-load) contains instructions only. Other apps that read Claude skills may use them. The [installer](../scripts/caller-skill.mjs) reuses an exact match or reserves a new directory and [copies files exclusively](https://nodejs.org/docs/latest-v24.x/api/fs.html#fscopyfilesyncsrc-dest-mode), publishing SKILL.md last. A copy survives moving the checkout but does not track later edits. An interrupted copy can be incomplete. Setup preserves it for inspection along with any local edits. The [terminal exercises](../tests/wizard-pty.py) cover startup failure, adding a client while running and recovery after a native save. These checks do not establish Claude session visibility, a conversation or delivery.

### Standalone registration helper

`npm run setup:claude` composes one native HTTP entry from the existing `runtime.json` and `connection.json`. It invokes `claude mcp add-json --scope user jobber -` with serialized JSON on stdin. It does not load `.env`, edit application settings, install a skill, or contact the MCP endpoint. Check service readiness through the launcher before registration.

Claude owns persistence and duplicate-name handling. A duplicate fails without replacement, so the helper cannot overwrite an existing entry or unrelated configuration. Use the [private repair procedure](../skills/jobber-setup/references/claude-mcp.md#2-register-the-private-connection) for an intentional replacement.

Static private headers keep setup to one operation. They duplicate the generated credential into Claude's private configuration and backups. A changed origin or credential requires updating that entry. Claude's supported `headersHelper` could refresh headers on connection, but it adds an executable and per-connection process. The current launcher contract does not require that extra mechanism. Native environment expansion also requires a credential variable in the client's environment, which Jobber's launcher does not export.

The helper checks for a ready launcher record, parses its [local origin](https://nodejs.org/download/release/v26.14.0/docs/api/url.html#urlparseinput-base) and verifies [Eve process ownership](storage.md#timezone-independent-process-ownership) before reading the password. This catches a stale record. The service can still stop after the check. It passes an argument array without a shell. JSON serialization handles the entry, and native UTF-8/Base64 encoding matches the existing launcher. Malformed JSON errors identify the file without echoing credential text. Native nonzero exits remain failures.

For R runtime-record bytes, K credential bytes, and C existing client-config bytes, composition takes O(R + K) time and memory. Text, parsed objects, and serialized input overlap briefly. Claude additionally reads and writes its own configuration, with cost dependent on C and native backup behavior. One process identity check and one Claude command run per registration. The helper adds no polling or recurring process. It does not contact Jobber or start a model workload.

Contracts: [Claude stdin registration](https://code.claude.com/docs/en/mcp#add-mcp-servers-from-json-configuration), [scopes](https://code.claude.com/docs/en/mcp#mcp-installation-scopes), [dynamic headers](https://code.claude.com/docs/en/mcp#use-dynamic-headers-for-custom-authentication), [Node process creation](https://nodejs.org/download/release/v24.12.0/docs/api/child_process.html#child_processspawncommand-args-options), [file reads](https://nodejs.org/docs/latest-v24.x/api/fs.html#fsreadfilesyncpath-options), and [Buffer encoding](https://nodejs.org/docs/latest-v24.x/api/buffer.html#static-method-bufferfromstring-encoding), and [URL resolution](https://nodejs.org/download/release/v24.12.0/docs/api/url.html#new-urlinput-base). The Node APIs used here apply to the package's Node 24-or-later requirement.

## Verify local behavior

In the [isolated contributor checkout](../CONTRIBUTING.md#run-the-local-checks) after building, set `PROBE_DIRECTORY` to a private temporary directory and run `node --test tests/trusted-callers.mjs`. This check starts Eve twice on loopback with schedules and memory off. It uses [two MCP clients](https://ts.sdk.modelcontextprotocol.io/v2/clients/connect) and A2A requests. An [Eve hook](https://eve.dev/docs/guides/hooks#cancel-the-running-turn-from-a-hook) cancels each turn before inference.

The check recovered an earlier selected MCP turn after a follow-up on a new port. Repeating an A2A message with its original ID recovered the same task. A new message continued that context as a second task. These observations cover settled turns. Test live answers, approvals, sign-in and actual host removal separately with permission.

For the built service, [the managed restart check](../CONTRIBUTING.md#check-a-managed-restart) uses the [MCP client](https://ts.sdk.modelcontextprotocol.io/v2/clients/connect) to [list tools](https://modelcontextprotocol.io/specification/2025-11-25/server/tools#listing-tools) and reads the [Eve 1.27 Agent Card](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/channels/a2a/agent-card.ts#L65-L90). It checks every selected name against live status and queries each shared interface once per launch. A local restart recovered both interfaces at the new address while caller delivery stayed `not established`. This checks discovery without registering a host or requesting inference.

## Caller skill and limits

The caller skill uses portable [Agent Skills frontmatter and relative references](https://agentskills.io/specification). Claude's [native personal-skill mechanism](https://code.claude.com/docs/en/skills#choose-where-skills-load) supports a complete directory or a directory symlink. The skill permits relevant model invocation and explicit `/jobber` invocation. Other clients require their own supported installation and authenticated journey before a compatibility claim.

On December 9, 2026, Claude Code 2.1.341 passed isolated configuration-only checks. Native stdin registration saved the exact HTTP entry. A duplicate exited with status 1 and preserved the original. An unrelated entry remained unchanged. Success and duplicate-error output contained neither the clearly nonsecret test credential nor its Basic header.

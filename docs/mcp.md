# Use Jobber through MCP or A2A

Jobber exposes its complete agent to trusted local callers. Each conversation has its own history. All callers use the same personal memory, tools, models and schedule controls.

## Connect a trusted assistant

1. In [setup](channels.md#choose-connections), select MCP or A2A. Add a named connection for each additional client. Helping with setup grants no access. Register a client only if you want it to call Jobber. These names organize setup. Every holder of the shared credential [acts as the same owner](https://eve.dev/docs/channels/mcp#invocation-ownership). They can [inspect the running agent](https://eve.dev/docs/channels/eve), use your local files and commands and act on a known conversation in the same protocol, including approvals.
2. Start Jobber. Check [`jobber status`](terminal.md#return-from-any-folder) privately. Find the selected ID under `connections`. When Jobber is ready, its `url` points to the current MCP endpoint or A2A Agent Card. Jobber cannot confirm a host registration from this record. Existing authenticated clients can keep using their registrations even if they predate the setup list.
3. Use the host’s private configuration on this computer. Keep the launcher on loopback. Only the owner or a trusted local operation should read the generated password from [`JOBBER_HOME/connection.json`](storage.md#paths-and-access). Use HTTP Basic with username `jobber-local`. For a header field, supply `Basic ` followed by Base64 of UTF-8 `jobber-local:<password>`. Protect the entire header like the password. Keep both out of chats, command arguments, logs and shared files.
4. Verify the connection in the selected host. A card or tool list verifies discovery only. Before submitting work, confirm the user wants the call and understands possible model and search charges.

| Connection | What to check |
| --- | --- |
| [MCP](https://eve.dev/docs/channels/mcp#configure-the-channel) | Use Streamable HTTP at `/eve/v1/mcp`. Discover `agent_start`, `agent_send`, `agent_get`, `agent_update` and `agent_cancel`. See the [caller skill](../skills/jobber/SKILL.md) for following a selected message. |
| [A2A 1.0](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/docs/channels/a2a.mdx#configure-the-channel) | Read `/.well-known/agent-card.json` without credentials. Verify its JSONRPC interface advertises exactly the running local origin plus `/eve/v1/a2a` before sending Basic. The public, cacheable card includes skill descriptions. Keep them free of private details. Use [the A2A procedure](../skills/jobber/references/a2a.md) for tasks, questions and cancellation. |

Follow the MCP guides for [Claude Code](../skills/jobber-setup/references/claude-mcp.md), [Codex](../skills/jobber-setup/references/codex-mcp.md) or [OpenCode](../skills/jobber-setup/references/opencode-notifications.md). Use MCP for [OpenClaw](../skills/jobber-setup/references/openclaw.md) and [Hermes](../skills/jobber-setup/references/hermes-notifications.md) too. The [OpenClaw](https://github.com/openclaw/openclaw/blob/1cb84450d50ab14ed2bc8cdb3833eebf3a4d0da9/extensions/a2a/src/outbound.ts#L58-L96) and [Hermes](https://github.com/NousResearch/hermes-agent/blob/a6a705983d77be85fa50121eb5f7768f4f6c321d/plugins/platforms/a2a/tools.py#L49-L66) A2A clients reviewed use Bearer authentication. Other clients need verification of local access, Basic support and the selected protocol.

## Repair or remove one connection

- **After restart**, check status before reconnecting. Port `0` selects an available port. A previous port can belong to another service. Refresh each affected host entry privately, reload its connection and rediscover the card or tools. Reuse the original conversation references on the same release and installation. After an [upgrade](storage.md#upgrading-eve), start a new conversation if the old release is unavailable, even if the conflict is marked retryable. Never replay an uncertain MCP submission just because the transport closed.
- **In setup**, repair or deselect only the intended connection. Review the changes, rebuild and restart. Jobber leaves clients’ private settings alone. To disconnect a host, disable or remove the matching entry in that host’s own scope. Preserve unrelated entries and recheck the remaining clients. Copies of the owner password stay valid.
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

## Private Claude registration

`npm run setup:claude` composes one native HTTP entry from the existing `runtime.json` and `connection.json`. It invokes `claude mcp add-json --scope user jobber -` with serialized JSON on stdin. It does not load `.env`, edit application settings, install a skill, or contact the MCP endpoint. Check service readiness through the launcher before registration.

Claude owns persistence and duplicate-name handling. A duplicate fails without replacement, so the helper cannot overwrite an existing entry or unrelated configuration. Setup handles an intentional replacement through native scoped removal and addition.

Static private headers keep setup to one operation. They duplicate the generated credential into Claude's private configuration and backups. A changed origin or credential requires updating that entry. Claude's supported `headersHelper` could refresh headers on connection, but it adds an executable and per-connection process. The current launcher contract does not require that extra mechanism. Native environment expansion also requires a credential variable in the client's environment, which Jobber's launcher does not export.

The helper checks for a ready launcher record, parses its [local origin](https://nodejs.org/download/release/v26.14.0/docs/api/url.html#urlparseinput-base) and verifies [Eve process ownership](storage.md#timezone-independent-process-ownership) before reading the password. This catches a stale record. The service can still stop after the check. It passes an argument array without a shell. JSON serialization handles the entry, and native UTF-8/Base64 encoding matches the existing launcher. Malformed JSON errors identify the file without echoing credential text. Native nonzero exits remain failures.

For R runtime-record bytes, K credential bytes, and C existing client-config bytes, composition takes O(R + K) time and memory. Text, parsed objects, and serialized input overlap briefly. Claude additionally reads and writes its own configuration, with cost dependent on C and native backup behavior. One process identity check and one Claude command run per registration. The helper adds no polling or recurring process. It does not contact Jobber or start a model workload.

Contracts: [Claude stdin registration](https://code.claude.com/docs/en/mcp#add-mcp-servers-from-json-configuration), [scopes](https://code.claude.com/docs/en/mcp#mcp-installation-scopes), [dynamic headers](https://code.claude.com/docs/en/mcp#use-dynamic-headers-for-custom-authentication), [Node process creation](https://nodejs.org/download/release/v24.12.0/docs/api/child_process.html#child_processspawnsynccommand-args-options), [file reads](https://nodejs.org/docs/latest-v24.x/api/fs.html#fsreadfilesyncpath-options), and [Buffer encoding](https://nodejs.org/docs/latest-v24.x/api/buffer.html#static-method-bufferfromstring-encoding), and [URL resolution](https://nodejs.org/download/release/v24.12.0/docs/api/url.html#new-urlinput-base). The Node APIs used here apply to the package's Node 24-or-later requirement.

## Verify local behavior

In the [isolated contributor checkout](../CONTRIBUTING.md#run-the-local-checks) after building, set `PROBE_DIRECTORY` to a private temporary directory and run `node --test tests/trusted-callers.mjs`. This check starts Eve twice on loopback with schedules and memory off. It uses [two MCP clients](https://ts.sdk.modelcontextprotocol.io/v2/clients/connect) and A2A requests. An [Eve hook](https://eve.dev/docs/guides/hooks#cancel-the-running-turn-from-a-hook) cancels each turn before inference.

The check recovered an earlier selected MCP turn after a follow-up on a new port. Repeating an A2A message with its original ID recovered the same task. A new message continued that context as a second task. These observations cover settled turns. Test live answers, approvals, sign-in and actual host removal separately with permission.

For the built service, [the managed restart check](../CONTRIBUTING.md#check-a-managed-restart) uses the [MCP client](https://ts.sdk.modelcontextprotocol.io/v2/clients/connect) to [list tools](https://modelcontextprotocol.io/specification/2025-11-25/server/tools#listing-tools) and reads the [Eve 1.27 Agent Card](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/channels/a2a/agent-card.ts#L65-L90). It checks every selected name against live status and queries each shared interface once per launch. A local restart recovered both interfaces at the new address while caller delivery stayed `not established`. This checks discovery without registering a host or requesting inference.

## Caller skill and limits

The caller skill uses portable [Agent Skills frontmatter and relative references](https://agentskills.io/specification). Claude's [native personal-skill mechanism](https://code.claude.com/docs/en/skills#choose-where-skills-load) supports a complete directory or a directory symlink. The skill permits relevant model invocation and explicit `/jobber` invocation. Other clients require their own supported installation and authenticated journey before a compatibility claim.

On December 9, 2026, Claude Code 2.1.341 passed isolated configuration-only checks. Native stdin registration saved the exact HTTP entry. A duplicate exited with status 1 and preserved the original. An unrelated entry remained unchanged. Success and duplicate-error output contained neither the clearly nonsecret test credential nor its Basic header.

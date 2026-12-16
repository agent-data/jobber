# Use Jobber through MCP

Jobber exposes the complete agent through Eve's native Streamable HTTP channel at `/eve/v1/mcp`. The channel reuses the launcher's generated Basic owner credential. Jobber retains its instructions, tools, models, memory, and scheduling configuration.

For the ordered connection procedure, use [Claude Code setup](../skills/jobber-setup/references/claude-mcp.md) or the [Codex setup](../skills/jobber-setup/references/codex-mcp.md). They cover the existing launcher, private registration, and caller-skill loading. The [caller skill](../skills/jobber/SKILL.md) explains how another agent follows the conversation.

```mermaid
flowchart LR
  C[Caller with Jobber skill] -->|Five MCP tools| E[Eve MCP channel]
  E -->|Owned invocation and delivery| J[Complete Jobber agent]
  J -->|Selected turn state and result| E
  E --> C
```

This diagram describes the implemented boundary. It does not claim a completed live client conversation. The [maintained MCP patch](../patches/MCP.md) owns the native contracts and installation evidence.

## Guidance ownership

| Material | Responsibility |
| --- | --- |
| Jobber's `agent/instructions.md` | Stable purpose, judgment, and behavior |
| Discovered MCP descriptions and schemas | Exact operation arguments, results, and constraints |
| External `skills/jobber/` | Delegation and conversation coordination |
| External `skills/jobber-setup/` | Installation, private connection, and client setup |
| Jobber's `agent/skills/` | Its own preference, research, and ongoing-search procedures |

The caller uses returned `invocationId` and `deliveryId` values to follow selected work. Its normal conversation context retains these references. No additional registry or transcript store is introduced. A selected read follows the associated turn, including its eventual result after pending input. Several deliveries can share that turn.

Follow the connected schemas rather than copying a fixed schema into a client prompt. A client can prefix tool names. A read without a delivery selector follows the latest state. Unknown or lost references do not enable conversation discovery. A new conversation is an explicit choice.

## Notification guidance boundary

The caller's [received-update procedure](../skills/jobber/references/received-updates.md) separates Jobber content from human instructions. It retains original-message identity and uses actual MCP references for follow-up. An originating scheduled Eve session is provenance, not an owned MCP invocation.

The [notification setup procedure](../skills/jobber-setup/references/notifications.md) owns destination selection and operating requirements. The [notification module contract](../notifications/README.md) owns persistence, recipient binding, recovery, and their observed evidence. Codex-specific configuration and storage contracts remain in its focused reference. Codex registration requires an available native configuration interface. Keep the header and configuration private.

Runtime guidance retains Jobber's qualitative judgment. Continuing hiring intent supports an adaptive next check. Independent Eve sessions own scheduled work. Evidence saves and next-check decisions precede the terminal notification or quiet action. Ordinary foreground replies remain in their conversation.

Verify client registration, scheduled delivery, visible display, recovery, and follow-up separately. Ordinary MCP access cannot prove proactive delivery.

## Private Claude registration

`npm run setup:claude` composes one native HTTP entry from the existing `runtime.json` and `connection.json`. It invokes `claude mcp add-json --scope user jobber -` with serialized JSON on stdin. It does not load `.env`, edit application settings, install a skill, or contact the MCP endpoint. Check service readiness through the launcher before registration.

Claude owns persistence and duplicate-name handling. A duplicate fails without replacement, so the helper cannot overwrite an existing entry or unrelated configuration. Setup handles an intentional replacement through native scoped removal and addition.

Static private headers keep setup to one operation. They duplicate the generated credential into Claude's private configuration and backups. A changed origin or credential requires updating that entry. Claude's supported `headersHelper` could refresh headers on connection, but it adds an executable and per-connection process. The current launcher contract does not require that extra mechanism. Native environment expansion also requires a credential variable in the client's environment, which Jobber's launcher does not export.

The helper uses synchronous file reads and one synchronous child because it is a short registration command, not a server request handler. It passes an argument array without a shell. JSON serialization handles the entry, and native UTF-8/Base64 encoding matches the existing launcher. Malformed JSON errors identify the file without echoing credential text. Native nonzero exits remain failures.

For R runtime-record bytes, K credential bytes, and C existing client-config bytes, composition takes O(R + K) time and memory. Text, parsed objects, and serialized input overlap briefly. Claude additionally reads and writes its own configuration, with cost dependent on C and native backup behavior. One short child process runs per registration. The helper adds no polling or recurring process. It does not contact Jobber or start a model workload.

Contracts: [Claude stdin registration](https://code.claude.com/docs/en/mcp#add-mcp-servers-from-json-configuration), [scopes](https://code.claude.com/docs/en/mcp#mcp-installation-scopes), [dynamic headers](https://code.claude.com/docs/en/mcp#use-dynamic-headers-for-custom-authentication), [Node process creation](https://nodejs.org/download/release/v24.12.0/docs/api/child_process.html#child_processspawnsynccommand-args-options), [file reads](https://nodejs.org/docs/latest-v24.x/api/fs.html#fsreadfilesyncpath-options), and [Buffer encoding](https://nodejs.org/docs/latest-v24.x/api/buffer.html#static-method-bufferfromstring-encoding), and [URL resolution](https://nodejs.org/download/release/v24.12.0/docs/api/url.html#new-urlinput-base). The Node APIs used here apply to the package's Node 24-or-later requirement.

## Caller skill and limits

The caller skill uses portable [Agent Skills frontmatter and relative references](https://agentskills.io/specification). Claude's [native personal-skill mechanism](https://code.claude.com/docs/en/skills#choose-where-skills-load) supports a complete directory or a directory symlink. The skill permits relevant model invocation and explicit `/jobber` invocation. Other clients require their own supported installation and authenticated journey before a compatibility claim.

On December 9, 2026, Claude Code 2.1.341 passed isolated configuration-only checks. Native stdin registration saved the exact HTTP entry. A duplicate exited with status 1 and preserved the original. An unrelated entry remained unchanged. Success and duplicate-error output contained neither the clearly nonsecret test credential nor its Basic header.

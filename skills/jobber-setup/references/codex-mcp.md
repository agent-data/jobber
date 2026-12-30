# Connect Codex to Jobber

Keep registration in a trusted local operation outside the agent transcript. Only the user or a private helper may handle credentials. Stop if this requires exposing secrets to the agent.

For ordinary calls, choose [Codex in setup](../../../docs/mcp.md#codex-and-opencode). Confirm the intended user profile. Approve the connection with or without the optional caller skill. Check `/mcp` in a fresh session in the intended project. Use the rest of this reference for private verification, repair or separately requested updates.

## 1. Identify the installation and selected host

If Jobber is not ready, return to [the wizard](../../../README.md#get-started). Check the service and client from the selected checkout root.

```sh
npm run status
npm run remote-info
command -v codex
codex --version
codex mcp add --help
```

Resolve the executable for the intended receiving surface. Inspect that executable's version and help. An older PATH CLI can differ from the binary used by Desktop. Use a discovered installation path rather than a hardcoded application-bundle path.

**Continue when:** You identified the actual executable, version, receiving surface, and configuration owner.

## 2. Prepare the native MCP registration

[Jobber’s registration helper](../../../scripts/coding-clients.mjs) uses the local Codex [App Server](https://learn.chatgpt.com/docs/app-server#initialization). It checks the user and effective `mcp_servers.jobber` entry with `config/read`. For an absent entry it uses `config/value/write` with the observed version. It then checks the result. A conflicting or unverified entry needs private review. Preserve custom headers, permissions and other settings.

The private user configuration stores the current Jobber URL and a copy of the complete Basic header in `http_headers.Authorization`. Keep both `config/read` and `mcp get --json` output private. For a manual connection, `env_http_headers` needs a variable in the actual client process. A shell export cannot configure an already running desktop app. The bearer-token option cannot supply Basic authentication. See [Codex HTTP settings](https://learn.chatgpt.com/docs/extend/mcp#streamable-http-servers).

## 3. Make the complete caller skill available

If the owner requested the skill, verify the installed `skills/jobber/` copy including its references. Codex's personal location is `$HOME/.agents/skills/jobber`. Inspect an existing destination before changing it. Preserve unrelated skills.

A directory symlink keeps the maintained source authoritative while that source remains available. A complete folder copy suits a source that will move. Duplicate skill names do not merge.

Use `$jobber` for explicit invocation. In CLI or IDE, `/skills` lists available skills. Native `skills/list` can inspect the caller's directory and request `forceReload` where the selected version supports it. Availability does not establish that a caller read the skill.

Check actual invocation separately. Stop here for ordinary calls. Continue only for an approved update destination.

## 4. Bind the real existing conversation

The December 9 inspection found PATH 0.144.3 without queue ingress and Desktop-bundled 0.174.0-alpha.17 with experimental queue methods. These observations establish capabilities, not a universal minimum version or Desktop delivery support. Resolve any required upgrade with the user.

Record the selected runtime host, effective `CODEX_HOME`, and SQLite location. Check the effective [`sqlite_home` setting](https://learn.chatgpt.com/docs/config-file/config-reference) before relying on the [adapter’s `CODEX_SQLITE_HOME`](../../../notifications/codex.mjs). Matching thread IDs alone do not prove matching stores.

The current adapter runs locally and has no remote-host or profile setting. Preserve the receiving host's configuration. Resolve any required profile or remote route before selecting this adapter.

Inspect the current native conversation metadata. `CODEX_THREAD_ID` can identify a candidate, but it is not authorization or proof of the intended receiver. A delegated setup task must not silently bind its own subagent thread.

Resolve the candidate through native metadata, such as `read_thread` without turns or App Server `thread/read`. Check the UUID, host, directory, and available parent/ephemeral status. Ask which existing conversation the user intends when the result is ambiguous.

Preserve an existing explicit destination. Otherwise, describe the proposed conversation before saving it. Use its real UUID. Do not substitute a new receiver thread, latest-thread lookup, or a title match.

In `JOBBER_HOME/config.json`, add a [receiver](notifications.md#1-establish-the-intended-destination) to `notifications.destinations` using the fields below.

| Field | Meaning |
| --- | --- |
| `kind` | `codex` selects the Codex adapter. |
| `executable` | Resolved native executable for this destination. |
| `codexHome` | Selected existing Codex configuration and state home. |
| `sqliteHome` | Optional explicit SQLite environment location, subject to native configuration precedence. |
| `threadId` | Selected existing receiving thread UUID. |

Keep `notifications.recoveryCron` separate from receiver settings.

Reconcile these fields with the selected release before applying them. The application's `notifications/README.md` owns the configuration contract. Keep all destination data under the existing settings owner.

Withdrawing the Codex receiver leaves unrelated delivery and recovery running. Input already accepted by Codex stays with Codex. The default recovery expression is `*/5 * * * *`, also configurable through `JOBBER_NOTIFICATION_RECOVERY_CRON`.

Each original retains its selected recipient. Changing the destination does not transfer pending originals to another thread or store. A transport executable repair can preserve the same recipient. Explain a recipient mismatch and preserve the pending original.

A configuration save does not enable an already running build automatically. Follow the release's normal configuration, build, and restart procedure. Review pending schedules and updates before startup because startup can resume work.

**Continue when:** The intended existing thread and its actual store match the configured route, or the remaining binding check is explicit.

## 5. Explain receipt, replay, and follow-up

The candidate adapter uses native App Server JSONL for queue admission and reconciliation. It targets the existing thread without creating a second assistant. Codex can then run that conversation's model and tools. Each consumed update can incur model usage.

The native queue receives user input. Jobber's envelope identifies the content as an external Jobber update. Preserve that provenance when the receiving agent presents it. A notification identity or queue receipt is not a Jobber MCP invocation reference.

Jobber and its existing worker must run to attempt delivery and recover pending originals. The receiving Codex runtime must consume the selected store's queue. Its actual Desktop consumption and reopen behavior still require qualification.

Native queued input can wait behind active work. An explicit stop can suppress automatic dispatch. Preserve that stop and use the host's deliberate resume control when the user chooses to resume.

A queue receipt proves admission. It does not prove a completed answer, visible display, or human reading. `clientUserMessageId` provides correlation, not idempotency. Lost acknowledgment requires native reconciliation before considering another send.

Follow [notification setup](notifications.md) for the selected checks and handoff. Use the caller skill's received-update procedure for follow-up through real MCP references and retained findings.

**Complete when:** The handoff names the selected host/version, binding, configured connection, skill path, observed checks, and unqualified delivery behavior.

## Diagnose the selected path

| Observed problem | Next action |
| --- | --- |
| MCP exists but queue ingress is absent | Check the selected executable/version. Discuss a supported version choice before changing it. |
| MCP authentication fails | Check the current origin and private Basic registration without exposing the credential. |
| Native write returns a conflict or override | Re-read the user layer and effective project configuration. Preserve intervening settings. |
| Shared App Server ownership conflicts with the candidate route | Resolve the supported connection with the existing owner. Keep pending originals. |
| Receipt exists but no update appears | Inspect the intended receiver's loaded/busy/stopped state. Report admission separately from display. |
| Queue admission is uncertain | Retain the original and native correlation. Reconcile through supported queue/history lookup. |
| A finding cannot be read | Check the Jobber connection and supplied evidence reference through a valid MCP conversation. |

## Native contracts

- [Streamable HTTP configuration](https://learn.chatgpt.com/docs/extend/mcp#streamable-http-servers) defines header mechanisms and native registration.
- [App Server](https://learn.chatgpt.com/docs/app-server#api-overview) defines configuration, thread metadata, and skill methods.
- [Versioned configuration owner](https://github.com/openai/codex/blob/097a2c3a077df104c771fd85e4707ed8030b0579/codex-rs/app-server/src/config_manager_service.rs#L298) defines version checks, merge behavior, and effective overrides.
- [Skill discovery](https://learn.chatgpt.com/docs/build-skills#where-codex-loads-local-skills) defines personal folders and invocation.
- [Storage locations](https://learn.chatgpt.com/docs/config-file/environment-variables#core-locations) define home and SQLite precedence.
- [Versioned queue owner](https://github.com/openai/codex/blob/097a2c3a077df104c771fd85e4707ed8030b0579/codex-rs/ext/queue/src/service.rs#L275) defines admission and dispatch behavior.

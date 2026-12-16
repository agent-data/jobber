# Connect Codex to Jobber

Keep registration in a trusted local operation outside the agent transcript. Only the user or a private helper may handle credentials. Stop if this requires exposing secrets to the agent.

Use this reference for Codex MCP registration, caller-skill loading, an existing notification destination, or Codex delivery diagnosis.

Verify native registration and proactive delivery separately. Honor the user's stated review checkpoints and existing setup authorization.

## 1. Identify the installation and selected host

Follow [local setup](local-setup.md) for Jobber readiness. Run supported inspection commands from the selected checkout root:

```sh
npm run status
npm run remote-info
command -v codex
codex --version
codex mcp add --help
```

Resolve the executable for the intended receiving surface. Inspect that executable's version and help. An older PATH CLI can differ from the binary used by Desktop. Use a discovered installation path rather than a hardcoded application-bundle path.

The December 9 inspection found PATH 0.144.3 without queue ingress and Desktop-bundled 0.174.0-alpha.17 with experimental queue methods. These observations establish capabilities, not a universal minimum version or Desktop delivery support. Resolve any required upgrade with the user.

Record the selected runtime host, effective `CODEX_HOME`, and SQLite location. The `sqlite_home` configuration takes precedence over `CODEX_SQLITE_HOME`. Matching thread IDs alone do not prove matching stores.

The current adapter runs locally and has no remote-host or profile setting. Preserve the receiving host's configuration. Resolve any required profile or remote route before selecting this adapter.

**Continue when:** You identified the actual executable, version, receiving surface, and configuration owner.

## 2. Prepare the native MCP registration

Read the current Jobber origin from `JOBBER_HOME/runtime.json` inside the private registration operation. Append `/eve/v1/mcp` to that origin. A saved ready state does not replace a live service check.

Read the generated password from `JOBBER_HOME/connection.json` inside that same operation. Compose `Basic ` plus Base64 of UTF-8 `jobber-local:<password>`. Keep the credential and resulting header out of chat, command arguments, and normal output.

Codex's native HTTP configuration accepts `url` and `http_headers.Authorization`. This static-header candidate stores a second credential copy in Codex's private configuration. Explain that consequence. Refresh only the intended entry if Jobber's origin or credential changes.

`bearer_token_env_var` creates Bearer authentication, so it does not carry this Basic header. `env_http_headers` names environment variables available to the receiving process. A shell export does not configure an already running Desktop process.

Use an exposed native configuration interface when available. If none is available, leave registration pending. Jobber has no Codex registration helper.

For an authorized native configuration operation:

1. Read `config/read` with `includeLayers` and the caller's `cwd`.
2. Consume the response privately. Record the user-layer path and version without printing configuration secrets.
3. Inspect the existing `mcp_servers.jobber` entry. Reuse a matching entry.
4. Preserve intentional approvals, timeouts, disabled state, other headers, and unrelated servers. Resolve conflicting authentication explicitly.
5. Apply only the intended fields through `config/batchWrite`, with the read `expectedVersion`.
6. Use `upsert` to merge a table or `replace` for an intentionally replaced field. Preserve the rest of `mcp_servers`.
7. On a version conflict, read again and reconcile the intervening edit.
8. Re-read effective configuration for the caller's directory. An `okOverridden` result does not establish the effective connection.

These are public App Server methods, not assumed host tool names or shell commands. The selected native interface must expose them. The researched `mcp add` command lacks a static-header option. It can also contact OAuth discovery. Invocation overrides are not a persistence mechanism.

Print only nonsecret results: endpoint, credential presence, selected file/version, and effective status. `mcp get --json` and raw `config/read` replies can contain credentials. A saved entry is not an authenticated connection.

**Continue when:** The intended entry is effective, or the missing native registration capability is explicit.

## 3. Make the complete caller skill available

Use the maintained `skills/jobber/` directory, including its references. Codex's personal location is `$HOME/.agents/skills/jobber`. Inspect an existing destination before changing it. Preserve unrelated skills.

A directory symlink keeps the maintained source authoritative while that source remains available. A complete folder copy suits a source that will move. Duplicate skill names do not merge.

Use `$jobber` for explicit invocation. In CLI or IDE, `/skills` lists available skills. Native `skills/list` can inspect the caller's directory and request `forceReload` where the selected version supports it. Availability does not establish that a caller read the skill.

**Continue when:** The selected caller can discover the intended skill path. Actual invocation remains a live-journey check.

## 4. Bind the real existing conversation

Inspect the current native conversation metadata. `CODEX_THREAD_ID` can identify a candidate, but it is not authorization or proof of the intended receiver. A delegated setup task must not silently bind its own subagent thread.

Resolve the candidate through native metadata, such as `read_thread` without turns or App Server `thread/read`. Check the UUID, host, directory, and available parent/ephemeral status. Ask which existing conversation the user intends when the result is ambiguous.

Preserve an existing explicit destination. Otherwise, describe the proposed conversation before saving it. Use its real UUID. Do not substitute a new receiver thread, latest-thread lookup, or a title match.

Save the destination through `JOBBER_HOME/config.json`, using the selected release's supported notification fields:

| Field | Meaning |
| --- | --- |
| `notifications.destination.kind` | `codex` selects the Codex adapter. |
| `notifications.destination.executable` | Resolved native executable for this destination. |
| `notifications.destination.codexHome` | Selected existing Codex configuration and state home. |
| `notifications.destination.sqliteHome` | Optional explicit SQLite environment location, subject to native configuration precedence. |
| `notifications.destination.threadId` | Selected existing receiving thread UUID. |
| `notifications.recoveryCron` | Operational recovery cadence, separate from agent research timing. |

Reconcile these fields with the selected release before applying them. The application's `notifications/README.md` owns the configuration contract. Keep all destination data under the existing settings owner.

The default destination is `null`. It disables Jobber notification dispatch and recovery scheduling while preserving originals. It does not remove input already accepted by Codex. The default recovery expression is `*/5 * * * *`, also configurable through `JOBBER_NOTIFICATION_RECOVERY_CRON`.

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

# Jobber setup commands

Run these commands at the checkout root. Keep the same checkout, private home, and intentional environment overrides across commands. The wizard and JSON setup use the same review, preparation, and startup operations.

## Install dependencies

Follow [Get started](../../../README.md#get-started). Use Node.js 24 or 26 with npm. Check `uv --version` for the Python package path. The standard installation needs an Apple silicon Mac with macOS 14 or later for the Python packages. Local startup and restart were checked on macOS 15.5.

Run `npm ci --include=dev` in a fresh checkout. This replaces `node_modules`, installs the published SDK, and applies the eve and Linq patches. Preserve an existing compatible installation. Stop the selected service before replacing dependencies. Resolve a lock mismatch against the intended release. Use the lockfile and published packages for this revision.

By default, `JOBBER_HOME` is `~/.jobber`. Use a private directory outside the checkout. The directory and its plaintext `.env` file require owner-only access. Preserve the selected workflow directory and database. Keep the checkout private once it contains local runtime files.

## Create personal configuration

Review without writing.

```sh
npm run --silent setup -- --json
```

Inspect `status`, `missing`, `completed`, and `next`. Check `services.issue` and `services.install` when present. Read `choices` and `notices` even before model selection. Explain the [trust implications](../../../docs/channels.md#choose-connections). Have the user check `npm run status` privately before changing an existing instance. Compare the live state with `runtime`.

Ask for `openai`, `anthropic`, or `gateway`. For direct discovery, have the user enter the matching credential privately first. Set `PROVIDER` and `SEARCH_TEXT` to the user’s choices. Omit `--search` to list all options. Repeat to refresh.

```sh
npm run models -- list --provider "$PROVIDER" --search "$SEARCH_TEXT"
```

Retain the last successful list and its time if discovery fails. Offer exact entry. A listing does not prove access. For a custom direct endpoint, use the exact ID. Use a provider/model ID for Gateway.

Set `MODEL_ID` to the user’s selection. Use one `--channel` for each requested connection. Set `CHANNEL` to `terminal`, `linq` (also accepts `imessage`), `telegram`, `mcp` or `a2a`. For multiple clients or accounts use distinct names, such as `--channel mcp:work --channel mcp:personal`. Keep names free of private details. Omit saved choices to preserve them. Keep both provider and model together when changing either.

```sh
npm run --silent setup -- --json --provider "$PROVIDER" --model "$MODEL_ID" --channel "$CHANNEL"
```

For [Telegram](../../../docs/telegram.md#assistant-assisted-setup), include a receiving mode per bot in both review and apply, or leave it pending. For [Linq](linq.md), review each line and intended direct chat privately.

Use `--repair ID` to revisit a saved connection or `--remove ID` to remove a selection. Use the exact ID in `connections`. Ask separately before granting a client continuing access. For a host receiver, use [destination setup](notifications.md). Compare all retained choices and any reported removals before applying. Remove an assistant’s registration in its host separately. A copied owner password stays valid.

Add `--timezone` with the selected IANA name to change the local default. An existing schedule keeps its own time zone. See [model controls](../../../docs/model-controls.md) for reasoning and context options.

## Configure credentials

Give the user this command for a missing job search key. Only the user runs credential commands, in their own private terminal.

```sh
npm run setup -- --credential AGENT_DATA_API_KEY
```

The [agent-data dashboard](https://agent-data.motie.dev/) supplies this key. For other missing inputs, replace the name with the one reported by setup. Input stays concealed at the prompt. Jobber stores it as plaintext in the private home. Use `--replace` only for an intended replacement.

| Connection | Input name |
| --- | --- |
| OpenAI | `OPENAI_API_KEY` |
| Anthropic | `ANTHROPIC_API_KEY` |
| Vercel AI Gateway | `AI_GATEWAY_API_KEY` |
| Memory generation with a dedicated key | `HINDSIGHT_API_LLM_API_KEY` |
| Hindsight service with client authentication | `HINDSIGHT_API_KEY` |
| iMessage or SMS via [Linq](linq.md) | Account key and a private chat choice or personal phone. Use the input names shown per line. |
| [Telegram](../../../docs/telegram.md) | Bot token and, for an existing webhook, the secret and HTTPS address. Use the names shown per bot. |

Use only reported input names and presence indicators. Never read or forward the values. The shell overrides the private file. A user who wants to replace a saved value must first remove the conflicting shell override. Check custom destinations privately before approving credential use.

## Choose memory

- For `--memory managed`, Jobber runs Hindsight locally on CPU. Its installed provider default selects a separate generation model. A matching direct provider can reuse its key. With Gateway, add `--memory-provider openai` or `--memory-provider anthropic` for the chosen connection.
- For `--memory external`, add `--memory-url` with the existing API URL. Omit credentials, query strings, and fragments from the URL. The user supplies any service key privately. The external operator controls generation and availability.

Both modes use [local PostgreSQL](../../../docs/storage.md) for schedules. Setup inspects the existing environment. For a new environment, it uses uv with Python 3.12. The managed packages are `hindsight-api==1.3.1` and `pg0-embedded==0.18.1`. External memory needs only pg0. A compatible `PG0_EXECUTABLE` can supply it independently.

For an existing Python installation, set `JOBBER_HINDSIGHT_PYTHON` to its Python executable before review. Setup leaves custom installations intact. See [managed generation](../../../docs/managed-memory.md) for credential precedence and overrides.

## Prepare the installation

When `status` is `review`, review the choices, downloads, and any [Linq line and chat lookup](linq.md) or [Telegram account check](../../../docs/telegram.md). Repeat the review command with the same options and `--apply`. This saves settings and introduces editable `notification-preferences.md` in the workspace. Preserve edits and deliberate empty files.

If setup identifies custom destinations, let the user check them privately. Include `--accept-endpoints` with both preparation and startup only after explicit approval.

| Result | Next action |
| --- | --- |
| `needs-input` | Resolve the named inputs. Repeat the review with the intended choices. |
| `needs-confirmation` | Check the reported destinations before allowing access. |
| `stop-required` | Identify the running instance. Stop it with `npm run stop` after approval. |
| `needs-install` | Review the listed downloads. For approved installation, use the reported continuation command. It reuses completed edits. |
| `blocked` or `incomplete` | Follow the reported action and [troubleshooting](troubleshooting.md). Preserve completed work. |
| `needs-preparation` | Review again and finish preparation before startup. |
| `prepared` | Check memory, credentials and each connection’s next action. Optional lines or bots can still be pending. |

Once setup saves the choices, `npm run --silent setup -- --json --apply` reuses them. First startup can also download PostgreSQL and memory model files. Explain disk, RAM, network, and provider costs before continuing.

## Start and check Jobber

With approval, build and start from saved settings in one operation.

```sh
npm run --silent setup -- --json --start
```

Check `status` for `ready` and `heartbeatVerified` for `true`. Inspect `connections` and `destinations` separately. A pending optional listener can coexist with a healthy scheduler. Ask the user to check live status privately with `npm run status`. Check `dailyWakeUp` for the actual state, time zone, and next run. A verified heartbeat can be paused or deliberately removed. If first creation failed, follow [missing preference recovery](daily-wake-up.md#notification-guidance). Keep detailed status, diagnostics, and registration records private.

Use `npm run remote-info` to check authenticated access. Expect `kind` of `eve-agent-info` and `mode` of `production`. Never disable authentication. Give the user the [next step for each connection](../../../README.md#conversation-channels). Use the current [MCP or A2A address](../../../docs/mcp.md#connect-a-trusted-assistant) after every restart.

`npm run stop` preserves saved state. `npm run start` reuses the same build and enrollment. External Hindsight stays under its operator’s control. Preserve a disabled, changed, or deliberately removed heartbeat.

For later [model changes](../../../docs/model-controls.md), use `npm run models -- show`, `pick`, or `set`. Restart after changing process credentials. Rebuild for changes to service paths or memory routes. Check `pendingBuild` in private configuration diagnostics. They can include personal channel settings.

# Jobber setup commands

Run these commands at the checkout root. Keep the same checkout, private home, and intentional environment overrides across commands. The wizard and JSON setup use the same review, preparation, and startup operations.

## Install dependencies

Find the [existing installation](../SKILL.md#inspect-the-installation) first. Keep `JOBBER_HOME` (default `~/.jobber`) outside the checkout. Its directory and plaintext `.env` require [owner-only access](../../../docs/storage.md#private-input). Preserve the selected Workflow directory and database. Keep the checkout private once it contains local runtime files.

Check the operating system, architecture, Git, Node.js 24 or later on a POSIX host, npm (tested with 11) and `uv --version` for the standard Python path. Compare the [tested platforms](../../../README.md#install-the-preview) and [installation size](../../../docs/storage.md#installation-size) before downloading anything. Distinguish package compatibility from a tested launch. Allow room for the environment and caches. Retained files alone cannot predict transfer or peak disk use.

Run `npm ci --include=dev --no-audit` in a fresh checkout. It [replaces the base dependencies](https://docs.npmjs.com/cli/v11/commands/npm-ci/#description) and [applies the Eve patch](../../../patches/README.md#normal-installation). Keep a compatible installation. Before replacing dependencies, confirm the release and lockfile and obtain approval to stop the selected service.

## Prepare software only

For a check before connecting or a repair, choose only the requested features. Run this review with one `--feature` per task. It works while Jobber runs and leaves settings, credentials, services and accounts alone.

```sh
npm run --silent setup -- --json --software-only --feature linq-contacts
```

| Feature from `featureChoices` | Private next step |
| --- | --- |
| `linq-contacts` | The owner checks [shared-line contacts](linq.md) before setup. |
| `linq-listener` | The owner chooses the [line and direct chat](linq.md) or checks a failed local listener. |
| `opencode-updates` | Verify the [existing receiving session](opencode-notifications.md) privately before saving it. OpenCode callers alone need no client. |

Check `software[].ready` for reuse and `software[].features` for the tasks sharing each tool. For `needs-install`, explain `downloads`. After approval, add only `--install` to the same command. Keep `--apply`, account options and `--start` for ordinary setup.

Read the single JSON result even on failure. Check `completed` and `next`, resolve the reported issue and repeat the review with the same features. At `software-ready`, give the owner each feature’s `next` step. Only local software has been verified. A failed listener still needs a [restart](linq.md#start-stop-and-restart).

## Create personal configuration

Review without writing.

```sh
npm run --silent setup -- --json
```

Use `npm run --silent setup -- --help --json` for options. Keep `--json` on every review. Adding an action can change state. Supplying just provider and model without `--json` [writes contributor settings](../../../docs/storage.md#review-and-resume-setup).

- Compare `host.checkout` and `host.home` with the intended installation. Review reports this checkout and the local runtime record. Before changing an existing installation, have the owner check `npm run status` privately. It can contact external memory. If available, `appRoot` identifies the last launch folder, even after a stop.
- Inspect `status`, `missing`, `completed` and `next`. Read `guidance`, `choices`, `services` and `notices` before requesting credentials. Explain [who can use local tools](../../../docs/channels.md#choose-connections), where data goes and who charges for each choice. Address any `services.issue`.
- For `chatgpt`, have the owner [sign in privately](../../../docs/model-controls.md#connect-an-eligible-chatgpt-plan) with `npm run models -- login` on this computer. Codex is optional. Without it, have the owner check access to their OS credential store. Listing account models can renew sign-in.
- For `openai` or `anthropic`, direct API discovery needs the [matching key](#configure-credentials). For `gateway`, listing is public and usage requires a Gateway key. Check custom endpoints privately before using any key.

Set `PROVIDER` and `SEARCH_TEXT` to the user’s choices. Omit `--search` to list all options. Repeat to refresh.

```sh
npm run models -- list --provider "$PROVIDER" --search "$SEARCH_TEXT"
```

Retain the last successful list and its time if discovery fails. Offer exact entry. A listing does not prove access. For a custom direct endpoint, use the exact ID. Use a provider/model ID for Gateway.

Set `MODEL_ID` to the user’s selection. Add [memory options](#choose-memory) as needed and use one `--channel` for each requested connection. Set `CHANNEL` to `terminal`, `linq` (also accepts `imessage`), `telegram`, `mcp` or `a2a`. For multiple clients or accounts use distinct names, such as `--channel mcp:work --channel mcp:personal`. Keep names free of private details. Omit saved choices to preserve them. Keep both provider and model together when changing either.

```sh
npm run --silent setup -- --json --provider "$PROVIDER" --model "$MODEL_ID" --channel "$CHANNEL"
```

For [Telegram](../../../docs/telegram.md#assistant-assisted-setup), include a receiving mode per bot in both review and apply, or leave it pending. For [Linq](linq.md), review each line and intended direct chat privately.

Review `featureChoices` and `software` alongside the proposed connections. Ordinary setup automatically includes local Linq listeners and retained OpenCode receivers. Keep an owner-managed signed webhook separate. Include [additional features](#prepare-software-only) with repeated `--feature` flags on the review and apply commands. These requests last one command. `software` lists only requested tools. `downloads` combines missing tools with `services.install`.

Keep each new `--channel` and its selected receiving mode through the first approved `--apply`. Entering credentials alone leaves the selection unsaved. Use `--repair ID` to revisit a saved connection or `--remove ID` to remove a selection. Use the exact ID in `connections`. Ask separately before granting a client continuing access. For a host receiver, use [destination setup](notifications.md). Compare all retained choices and any reported removals before applying. Remove an assistant’s registration in its host separately. A copied owner password stays valid.

Add `--timezone` with the selected IANA name to change the local default. An existing schedule keeps its own time zone. See [model controls](../../../docs/model-controls.md) for reasoning and context options.

## Configure credentials

Resolve any `manualInputs` first. Have the user follow `next` privately, then repeat the same review. Keep a custom direct API base and key together in the shell or together in Jobber’s private `.env`. For a [Hindsight operation override](../../../docs/managed-memory.md#choosing-a-connection), have the user correct the matching key or endpoint at its source. These settings bypass the credential prompt.

Preparation requires a separate job search key. If missing, give the user this command. Only the user runs credential commands, in their own private terminal.

```sh
npm run setup -- --credential AGENT_DATA_API_KEY
```

The [agent-data dashboard](https://agent-data.motie.dev/) supplies this key. For other supported prompts, substitute the missing name from `credentials` after checking `manualInputs`. Input stays concealed at the prompt. Jobber stores it as plaintext in the private home. Use `--replace` only for an intended replacement.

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

- For `--memory managed`, Jobber runs Hindsight locally with CPU retrieval by default. Its installed provider default selects a separate generation model. Review the installed provider and model, including overrides and any billable fallback. Set `--memory-provider` to `chatgpt`, `openai` or `anthropic`, or keep a configured provider. Memory can reuse a matching public OpenAI or Anthropic key. Gateway needs a separate memory provider or external service.
- For `--memory external`, add `--memory-url` with the existing API URL. Omit credentials, query strings, and fragments from the URL. The user supplies any service key privately. The external operator controls generation and availability.

Both modes use [local PostgreSQL](../../../docs/storage.md) for schedules. Setup inspects the existing environment. For a new environment, it uses uv with Python 3.12. The managed packages are `hindsight-api==1.3.1` and `pg0-embedded==0.18.1`. External memory needs only pg0. A compatible `PG0_EXECUTABLE` can supply it independently.

For an existing Python installation, set `JOBBER_HINDSIGHT_PYTHON` to its Python executable before review. Setup leaves custom installations intact. See [managed generation](../../../docs/managed-memory.md) for credential precedence and overrides.

**For managed ChatGPT memory**, finish any [Eve sign-in](../../../docs/model-controls.md#connect-an-eligible-chatgpt-plan) first. After preparation, have the owner accept the wizard’s separate Hindsight prompt or run `npm run setup -- --memory-login` alone in their own terminal. Use the same computer, OS account, checkout, private home and environment. Wait for confirmation of [both sign-in and plan permission](../../../docs/managed-memory.md#sign-in-to-chatgpt-for-memory).

If interrupted, repeat only that command. It checks existing permission first, skips a completed login and leaves installation and pairing intact. Passive review can still show sign-in guidance because it leaves authorization unchecked. If a configured alternative can handle memory, explain its data access and possible charges. Restart a running service after repair with the owner’s approval.

## Prepare the installation

If resuming a pending memory sign-in, follow the [private sign-in step](#choose-memory) directly. To save changes when `status` is `review`, confirm the choices, downloads and any [Linq line and chat lookup](linq.md) or [Telegram account check](../../../docs/telegram.md). With Jobber stopped, repeat the review command with the same options and `--apply`. Before download approval, setup can save settings and credentials, create a missing `notification-preferences.md` file in the workspace and check Telegram. Declining downloads leaves completed changes in place. Linq lookup can follow installation. Preserve edits and deliberate empty files.

If setup identifies custom destinations, let the user check them privately. Include `--accept-endpoints` with both preparation and startup only after explicit approval.

| Result | Next action |
| --- | --- |
| `needs-input` | Resolve the named inputs. Repeat the review with the intended choices. |
| `needs-confirmation` | Check the reported destinations before allowing access. |
| `stop-required` | Identify the running instance. Stop it with `npm run stop` after approval. |
| `needs-install` | After approval for all `downloads`, follow the reported `--apply --install` command. Keep any `--repair`, `--feature` and approved endpoint flags. Setup reuses compatible software. |
| `blocked` or `incomplete` | Follow the reported action and [troubleshooting](troubleshooting.md). Preserve completed work. |
| `needs-preparation` | Review again and finish preparation before startup. |
| `needs-memory-login` | Complete [private memory sign-in](#choose-memory). Keep completed installation and pairing. |
| `prepared` | Check memory, credentials and each connection’s next action. Optional lines or bots can still be pending. |

After interruption, [review again](#create-personal-configuration). `completed` covers the current command. Reuse saved choices. Repeat unsaved options and explicit features. Leave completed removals out of the retry. Check [uncertain registrations](../../../docs/linq.md#listener-ownership) before retrying. Keep progress on stderr separate from the JSON result.

On first start, pg0 [extracts bundled PostgreSQL](../../../docs/storage.md#installation-size). Managed Hindsight may download retrieval models. Explain disk, RAM, network and provider costs before continuing.

## Start and check Jobber

After separate approval, build and start from saved settings. Starting can resume scheduled work and pending deliveries. Include `--accept-endpoints` if required and approved for this step.

```sh
npm run --silent setup -- --json --start
```

Check `status` for `ready` and `heartbeatVerified` for `true`. Check `connections` individually. The `destinations` list covers assistant receivers. Direct chats can receive updates even with an empty list. A pending listener or missing delivery client can coexist with a healthy scheduler. Follow the [software repair guidance](troubleshooting.md) for the affected entry. Ask the user to check live status privately with `npm run status`. Check `dailyWakeUp` for the actual state, time zone, and next run. A verified heartbeat can be paused or deliberately removed. If first creation failed, follow [missing preference recovery](daily-wake-up.md#notification-guidance). Keep detailed status, diagnostics, and registration records private.

Check [model readiness](../../../docs/model-controls.md#check-a-model-or-repair-a-blocked-choice) during review and after startup. In `modelReadiness`, check `main` (including scheduled work), `deep` and `quick` for this checkout. Before the first build, expect `pending-build` for main and deep. Follow the affected role’s `next` action. Resolving a model or creating the quick review adapter leaves account access and actual inference unverified.

Use `npm run remote-info` to check authenticated access. Expect `kind` of `eve-agent-info` and `mode` of `production`. Never disable authentication. Give the user the [next step for each connection](../../../README.md#conversation-channels). Use the current [MCP or A2A address](../../../docs/mcp.md#connect-a-trusted-assistant) after every restart.

`npm run stop` preserves saved state. `npm run start` reuses the same build and enrollment. External Hindsight stays under its operator’s control. Preserve a disabled, changed, or deliberately removed heartbeat.

For later [model changes](../../../docs/model-controls.md), use `npm run models -- show`, `pick`, or `set`. Restart after changing process credentials. Rebuild for changes to service paths or memory routes. Check `pendingBuild` in private configuration diagnostics. They can include personal channel settings.

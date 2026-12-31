# Setup commands for recovery and automation

For installation or changes, use [the terminal wizard](../../../README.md#get-started). Use this reference for scripted reviews, recovery and tests.

Run the examples in the selected checkout with Node 24+, npm, the same `JOBBER_HOME` and any intentional overrides. Keep your [private home](../../../docs/storage.md#private-input) outside the checkout. If setup supplied private tools, use the [confirmed launcher or full path](../../../docs/terminal.md#return-from-any-folder) from any directory. For example, `jobber setup --json` corresponds to `npm run --silent setup -- --json`. Pass options directly to the launcher.

## Prepare software only

For a check before connecting or a repair, choose only the requested features. Run this review with one `--feature` per task. It works while Jobber runs and leaves settings, credentials, services and accounts alone.

```sh
npm run --silent setup -- --json --software-only --feature linq-contacts
```

| Feature from `featureChoices` | Private next step |
| --- | --- |
| `linq-contacts` | Check [shared-line contacts](../../../docs/linq.md#prepare-the-line) before connecting. |
| `linq-listener` | Choose the [line and direct chat](linq.md) or check a failed local listener. |

Check `software[].ready` for reuse and `software[].features` for the tasks sharing the Linq CLI. For `needs-install`, review `downloads`. To approve them, add only `--install` to the same command. Keep `--apply`, account options and `--start` for ordinary setup.

Read the single JSON result even on failure. Check `completed` and `next`, resolve the reported issue and repeat the review with the same features. At `software-ready`, follow each feature’s `next` step. Only local software has been verified. A failed listener still needs a [restart](linq.md#start-stop-and-restart).

## Create personal configuration

Review without writing.

```sh
npm run --silent setup -- --json
```

Use `npm run --silent setup -- --help --json` for options. Keep `--json` on every review. Adding an action can change state. Supplying just provider and model without `--json` [writes contributor settings](../../../docs/storage.md#review-and-resume-setup).

- Compare `host.checkout` and `host.home` with the intended installation. Review reports this checkout and the local runtime record. Before changing an existing installation, check `npm run status` privately. It can contact external memory. If available, `appRoot` identifies the last launch folder, even after a stop.
- Inspect `status`, `missing`, `completed` and `next`. Read `guidance`, `choices`, `services` and `notices` before entering credentials. Check [who can use local tools](../../../docs/channels.md#choose-connections), where data goes and who charges for each choice. Address any `services.issue`.
- For `chatgpt`, [sign in privately](../../../docs/model-controls.md#connect-an-eligible-chatgpt-plan) with `npm run models -- login` on this computer. Codex is optional. Without it, check access to your OS credential store. Listing account models can renew sign-in.
- For `openai` or `anthropic`, direct API discovery needs the [matching key](#configure-credentials). For `gateway`, listing is public and usage requires a Gateway key. Check custom endpoints privately before using any key.

Set `PROVIDER` and `SEARCH_TEXT` to the provider and text you want to search. Omit `--search` to list all options. Repeat to refresh.

```sh
npm run models -- list --provider "$PROVIDER" --search "$SEARCH_TEXT"
```

Retain the last successful list and its time if discovery fails. You can enter an exact ID instead. A listing does not prove access. For a custom direct endpoint, use the exact ID. Use a provider/model ID for Gateway.

Set `MODEL_ID` to your selection. Add [memory options](#choose-memory) as needed and use one `--channel` for each requested connection. Set `CHANNEL` to `terminal`, `linq` (also accepts `imessage`), `telegram`, `mcp` or `a2a`. For multiple clients or accounts use distinct names, such as `--channel mcp:work --channel mcp:personal`. Keep names free of private details. Omit saved choices to preserve them. Keep both provider and model together when changing either.

```sh
npm run --silent setup -- --json --provider "$PROVIDER" --model "$MODEL_ID" --channel "$CHANNEL"
```

An assistant ID such as `mcp:work` selects a connection for manual setup. Even `mcp:claude` alone identifies no app or profile. Applying it grants no access and installs no skill. To register a supported client, use the [wizard’s named app](../../../docs/mcp.md#connect-a-trusted-assistant). Keep an existing registration intact while checking it.

When `nextAction` is `checklist`, an earlier memory save left optional connections unanswered. Resume the wizard, or review and apply explicit `--channel` choices. Include `--channel terminal` to skip extras. Adding a key alone leaves the checklist open.

For [Telegram](../../../docs/telegram.md#structured-setup-and-repair), include a receiving mode per bot in both review and apply, or leave it pending. For [Linq](linq.md), review each line and intended direct chat privately.

Review `featureChoices` and `software` alongside the proposed connections. Ordinary setup automatically includes the CLI for local Linq listeners. Keep an owner-managed signed webhook separate. Include [additional features](#prepare-software-only) with repeated `--feature` flags on the review and apply commands. These requests last one command. `downloads` combines the CLI, if needed, with `services.install`.

Keep each new `--channel` and its selected receiving mode through the first approved `--apply`. Entering credentials alone leaves the selection unsaved. Use `--repair ID` to revisit a saved connection or `--remove ID` to remove a selection. Use the exact ID in `connections`. Grant clients continuing access separately. For a host receiver, use [destination setup](notifications.md). Compare all retained choices and any reported removals before applying. Remove an assistant’s registration in its host separately. A copied owner password stays valid.

Add `--timezone` with the selected IANA name to change the local default. An existing schedule keeps its own time zone. See [model controls](../../../docs/model-controls.md) for reasoning and context options.

## Configure credentials

Resolve any `manualInputs` first. Follow `next` privately, then repeat the same review. Keep a custom direct API base and key together in the shell or together in Jobber’s private `.env`. For a [Hindsight operation override](../../../docs/managed-memory.md#choosing-a-connection), correct the matching key or endpoint at its source. These settings bypass the credential prompt.

Preparation requires a separate job search key. If missing, run this command in your private terminal. Enter the key at the prompt.

```sh
npm run setup -- --credential AGENT_DATA_API_KEY
```

The [agent-data account page](https://agent-data.motie.dev/settings/account#api-key) supplies this key. For other supported prompts, substitute the missing name from `credentials` after checking `manualInputs`. Input stays concealed at the prompt. Jobber stores it as plaintext in the private home. Use `--replace` only for an intended replacement.

| Connection | Input name |
| --- | --- |
| OpenAI | `OPENAI_API_KEY` |
| Anthropic | `ANTHROPIC_API_KEY` |
| Vercel AI Gateway | `AI_GATEWAY_API_KEY` |
| Memory generation with a dedicated key | `HINDSIGHT_API_LLM_API_KEY` |
| Hindsight service with client authentication | `HINDSIGHT_API_KEY` |
| iMessage, RCS or SMS via [Linq](linq.md) | Account key and a private chat choice or personal phone. Use the input names shown per line. |
| [Telegram](../../../docs/telegram.md) | Bot token and, for an existing webhook, the secret and HTTPS address. Use the names shown per bot. |

Use only reported input names and presence indicators. Never read or forward the values. [Saved model and search keys](../../../docs/storage.md#private-input) and their endpoints take precedence over shell values. For other credentials remove any conflicting shell override before replacing a saved value. Check custom destinations privately before approving credential use.

## Choose memory

- For `--memory managed`, Jobber runs Hindsight locally with CPU retrieval by default. Its installed provider default selects a separate generation model. Review the installed provider and model, including overrides and any billable fallback. Check [the supported connections](../../../docs/managed-memory.md#choosing-a-connection) before changing `--memory-provider`. Compatible chat and memory services can share an approved API key. For Gateway use a full model ID and check the provider and model after installation.
- For [built-in llama.cpp](../../../docs/managed-memory.md#built-in-llamacpp), let the owner select a GGUF file or approve a first-use download in guided setup. Software approval alone leaves this choice open. Never approve the model download for them.
- For `--memory external`, add `--memory-url` with the existing API URL. Omit credentials, query strings, and fragments from the URL. Supply any service key privately. The external operator controls generation and availability.

Both modes use [local PostgreSQL](../../../docs/storage.md) for schedules. Setup inspects the existing environment. For a new environment, it uses uv with Python 3.12. The managed packages are `hindsight-api==1.3.1` and `pg0-embedded==0.18.1`. External memory needs only pg0. A compatible `PG0_EXECUTABLE` can supply it independently.

For an existing Python installation, set `JOBBER_HINDSIGHT_PYTHON` to its Python executable before review. Setup leaves custom installations intact. See [managed generation](../../../docs/managed-memory.md) for credential precedence and overrides.

**For managed ChatGPT memory**, finish any [Eve sign-in](../../../docs/model-controls.md#connect-an-eligible-chatgpt-plan) first. After preparation, accept the wizard’s separate Hindsight prompt or run `npm run setup -- --memory-login` alone in your private terminal. Use the same computer, OS account, checkout, private home and environment. Wait for confirmation of [both sign-in and plan permission](../../../docs/managed-memory.md#sign-in-to-chatgpt-for-memory).

If interrupted, repeat only that command. It checks existing permission first, skips a completed login and leaves installation and pairing intact. Passive review can still show sign-in guidance because it leaves authorization unchecked. If a configured alternative can handle memory, check its data access and possible charges. Restart a running service after repair when ready.

## Prepare the installation

If resuming a pending memory sign-in, follow the [private sign-in step](#choose-memory) directly. To save changes when `status` is `review`, confirm the choices, downloads and any [Linq line and chat lookup](linq.md) or [Telegram account check](../../../docs/telegram.md). With Jobber stopped, repeat the review command with the same options and `--apply`. Before download approval, setup can save settings and credentials, create a missing `notification-preferences.md` file in the workspace and check Telegram. Declining downloads leaves completed changes in place. When `services.installBeforeSave` is true, replacing the saved memory connection requires successful installation first. If the owner approves, repeat the same choices with `--apply --install`. A decline or failure keeps the previous settings and credentials. If installation reveals a missing memory key or `memory-model`, expect `needs-input` and unchanged settings. Resolve any missing key, then review the unsaved choices again. Include `--memory-model` when requested. Linq lookup can follow installation. Preserve edits and deliberate empty files.

For a [running installation](../../../docs/storage.md#changing-a-running-installation), inspect `nextAction` and get approval for the affected service. Repeat `save` with `--apply`. For `restart-hindsight` include `--apply --restart hindsight`. Jobber can miss details from messages during the restart. For `restart-jobber` include `--apply --restart jobber`. Active work and listeners can be interrupted. Never increase the approved scope automatically.

If setup identifies custom destinations, check them privately. Include `--accept-endpoints` with both preparation and startup only after explicit approval.

| Result | Next action |
| --- | --- |
| `needs-input` | Resolve the named inputs. Repeat the review with the intended choices. |
| `needs-confirmation` | Check the reported destinations and the scope of any restart before allowing access. |
| `stop-required` | Identify the running instance. Stop it with `npm run stop` after approval. |
| `needs-install` | After approval for all `downloads`, follow the reported `--apply --install` command. Keep any `--repair`, `--feature` and approved endpoint flags. Setup reuses compatible software. |
| `blocked` or `incomplete` | Follow the reported action and [troubleshooting](troubleshooting.md). Preserve completed work. |
| `needs-preparation` | Read `nextAction` and `next`. Finish any pending checklist or other required preparation before startup. |
| `needs-memory-login` | Complete [private memory sign-in](#choose-memory). Keep completed installation and pairing. |
| `prepared` | Check memory, credentials and each connection’s next action. Optional lines or bots can still be pending. |

After interruption, [review again](#create-personal-configuration). `completed` covers the current command. Reuse saved choices. Repeat unsaved options and explicit features. Leave completed removals out of the retry. Check [uncertain registrations](../../../docs/linq.md#listener-ownership) before retrying. Keep progress on stderr separate from the JSON result.

On first start, pg0 [extracts bundled PostgreSQL](../../../docs/storage.md#installation-size). Managed Hindsight may download retrieval models. Review disk, RAM, network and provider costs before continuing.

## Start and check Jobber

After separate approval, build and start from saved settings. Starting can resume scheduled work and pending deliveries. Include `--accept-endpoints` if required and approved for this step.

```sh
npm run --silent setup -- --json --start
```

Check `status` for `ready` and `heartbeatVerified` for `true`. Check `connections` individually. The `destinations` list covers assistant receivers. Direct chats can receive updates even with an empty list. A pending Linq listener can coexist with a healthy scheduler. Follow the [software repair guidance](troubleshooting.md) for the affected entry. Check live status privately with `npm run status`. Check `dailyWakeUp` for the actual state, time zone, and next run. A verified heartbeat can be paused or deliberately removed. If first creation failed, follow [missing preference recovery](daily-wake-up.md#notification-guidance). Keep detailed status, diagnostics, and registration records private.

Check [model readiness](../../../docs/model-controls.md#check-a-model-or-repair-a-blocked-choice) during review and after startup. In `modelReadiness`, check `main` (including scheduled work), `deep` and `quick` for this checkout. Before the first build, expect `pending-build` for main and deep. Follow the affected role’s `next` action. Resolving a model or creating the quick review adapter leaves account access and actual inference unverified.

Use `npm run remote-info` to check authenticated access. Expect `kind` of `eve-agent-info` and `mode` of `production`. Never disable authentication. Follow the [next step for each connection](../../../docs/channels.md#check-each-connection). Use the current [MCP or A2A address](../../../docs/mcp.md#connect-a-trusted-assistant) after every restart.

`npm run stop` preserves saved state. `npm run start` reuses the same build and enrollment. External Hindsight stays under its operator’s control. Preserve a disabled, changed, or deliberately removed heartbeat.

For later [model changes](../../../docs/model-controls.md), use `npm run models -- show`, `pick`, or `set`. Restart after changing process credentials. Rebuild for changes to service paths or memory routes. Check `pendingBuild` in private configuration diagnostics. They can include personal channel settings.

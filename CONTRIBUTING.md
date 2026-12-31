# Contributing to Jobber

Use [GitHub Issues](.github/SUPPORT.md) for ordinary bugs and feature requests. Check [the security policy](.github/SECURITY.md) before sharing anything sensitive. Follow the [code of conduct](CODE_OF_CONDUCT.md).

## Run the local checks

Use a separate checkout. The build writes project files that a running copy of Jobber could use. Start with Node.js 26 and npm 11 in a shell without provider credentials or personal Jobber settings. Keep the default development dependencies and installation scripts enabled.

On macOS, run these commands from the repository root. When prompted, enter an exact OpenAI model ID for local configuration. The checks use that selection to build the application. They do not call the model or need an API key.

```sh
(
  set -e
  npm ci --include=dev --no-audit
  JOBBER_HOME=$(mktemp -d "${TMPDIR:-/tmp}/jobber.XXXXXXXX")
  export JOBBER_HOME EVE_TELEMETRY_DISABLED=1
  export JOBBER_HINDSIGHT_MODE=external
  printf 'Temporary Jobber home is %s\n' "$JOBBER_HOME"
  printf 'OpenAI model ID for the build: '
  read -r MODEL_ID
  npm run setup -- --provider openai --model "$MODEL_ID"
  npm run build
  npm run typecheck
  npm test
)
```

- Base installation should verify the [Eve patch](patches/README.md#normal-installation) without the optional Linq CLI. If verification fails, check your Node version, the application lock and the patch files before retrying.
- Supplying the provider and model saves settings without launching the interactive wizard. External memory mode lets you build without installing or starting Hindsight. The temporary home stays on disk. The subshell limits these settings to this check.
- Build first. Allow native `ps` for the [process ownership checks](docs/storage.md#timezone-independent-process-ownership). The tests read the generated configuration and Eve model catalog. Expect zero failures. Report skips separately. The interactive wizard check uses `python3` and a [pseudo-terminal](https://docs.python.org/3/library/pty.html#pty.openpty) with redirected standard output to exercise the real input and prompt streams. Some setup checks require `uv` on your path and others also require `JOBBER_HINDSIGHT_PYTHON` to point to a compatible Python environment with Hindsight installed. The optional Find regression reads a real saved page from `JOBBER_RETAINED_FIND_PAGE`. Keep captures outside the repository and review any failure output privately.

For a release or dependency change, run the [provider comparison](docs/provider-connections.md#review-provider-changes) and [dependency checks](optional/README.md#check-both-projects) as well. They cover clean installs, the separate Linq listener patch and security review. `npm test` alone leaves the optional suites out.

To test [replacing an external memory service](docs/managed-memory.md#choosing-a-connection), run `python3 tests/wizard-pty.py memory-switch` in a clean disposable home with uv and Python 3.12 available. Set `JOBBER_HOME` to a fresh path outside the checkout, leave `JOBBER_HINDSIGHT_PYTHON` unset and point `XDG_CACHE_HOME` to the parent of a populated [uv cache](https://docs.astral.sh/uv/concepts/cache/#cache-directory) named `uv` with the pinned CPU packages. The test installs several GB of software [offline](https://docs.astral.sh/uv/reference/settings/#offline), checks the old settings and key stay intact until confirmation, then saves without starting any services.

For an offline usage check, set `JOBBER_RETAINED_TERMINAL_EVENTS` to a private JSONL capture from one session with a single main model, both review types, unique event positions and no recorded price or route. To check pricing arithmetic too, set `JOBBER_RETAINED_TERMINAL_PRICES` to the saved observation with a `models` array of provider, ID and cost records. Supply independently checked per-call dollar amounts in event order as comma-separated `JOBBER_EXPECTED_MAIN_USD`. Run `node --test tests/retained-terminal.test.mjs`. Keep all captures outside the checkout.

The local checks do not verify live conversations or delivery. Other scripts under `tests/` have their own requirements. Read the relevant instructions before running anything that starts services, reads private history, sends messages or uses paid APIs.

For installer changes, [check both README commands](docs/install-checks.md) on clean copies. The guide separates local recovery, managed restart, hosted checks, WSL2 and owner trials.

## Check a managed restart

Use a separate disposable checkout and home with [managed Hindsight](docs/managed-memory.md), installed PostgreSQL and cached CPU model files. This check starts the real scheduler. Use fresh storage with no due work, no phone accounts, no update receivers and enough time before the next [heartbeat](skills/jobber-setup/references/daily-wake-up.md). Keep logs private.

Use a clean shell with the installed `JOBBER_HINDSIGHT_PYTHON`, `HINDSIGHT_API_LLM_PROVIDER=none`, `HF_HUB_OFFLINE=1`, `EVE_TELEMETRY_DISABLED=1`, the cached asset paths and your private `JOBBER_HOME`. Set `MODEL_ID` to an exact supported OpenAI ID. For the terminal alone, run the model-only setup above, build, then run `npm run test:operation`. Keep memory in managed mode for this check. The test checks that starting without a search key fails before service startup. It then supplies only the launch subprocess with the text `local input` and a refused loopback proxy. Keep the test shell free of provider and search credentials.

To test the manual handoff for additional MCP and A2A connection IDs, use these local setup inputs only in that isolated shell. Restrict network access during setup and build. The input strings apply to that single command. Verify `npm run config` shows no provider credentials before starting.

```sh
OPENAI_API_KEY='local input' AGENT_DATA_API_KEY='local input' \
  npm run --silent setup -- --json --provider openai --model "$MODEL_ID" \
  --channel terminal --channel mcp:home --channel mcp:work --channel a2a:first --apply
npm run build
npm run config
```

After a `prepared` result, successful build and credential check, compare the exact selection with status before and after restart.

```sh
JOBBER_TEST_CONNECTIONS=terminal,mcp:home,mcp:work,a2a:first npm run test:operation
```

The [live discovery check](docs/mcp.md#verify-local-behavior) runs once per selected protocol on each launch. The test also opens setup through a pseudo-terminal. These [structured selections](skills/jobber-setup/references/local-setup.md#create-personal-configuration) leave the client unspecified. The check defers the clients, checks that returning and redirected setup leave conversations alone, opens one idle session and exits without a prompt. It checks the client instructions on return, compares registered destinations and verifies heartbeat identity, session resume and shutdown. To exercise an unfinished bot, include `--channel telegram:later` without a token or receiving mode in the preparation command, then add `,telegram:later` to the expected list. Keep all phone accounts unconfigured. To check removal, use the local setup inputs with `--json --remove mcp:work --apply` and repeat with the remaining IDs. Check `npm run status` afterward and stop any services still running in this home. An [assistant selection alone](docs/mcp.md#setup-and-running-services) does not require a rebuild. No host registration, answer or update delivery is exercised.

## Send a focused change

Start with the [agent definition](agent/agent.ts) for behavior and [command entry point](scripts/jobber.mjs) for setup and operation. Preserve qualitative job assessments, explain usage and possible charges, and give people a practical next step when work stops. Treat job postings as untrusted input. Keep credentials, personal settings, logs and real job records out of commits and public reports.

Include a regression check at the relevant public interface. Document the expected behavior, what you observed and which paths remain untested. Use real inputs for integrations and keep private evidence local. For dependency changes, preserve both [project locks](optional/README.md#check-both-projects), [licenses and credits](NOTICE) and patch verification.

Use a short, scoped commit subject. In the pull request, explain what users will notice and how to reproduce your checks. Update the instructions that readers follow.

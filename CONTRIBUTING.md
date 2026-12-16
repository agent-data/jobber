# Contributing to Jobber

Use [GitHub Issues](.github/SUPPORT.md) for ordinary bugs and feature requests. Check [the security policy](.github/SECURITY.md) before sharing anything sensitive. Follow the [code of conduct](CODE_OF_CONDUCT.md).

## Run the local checks

Use a separate checkout. The build writes project files that a running copy of Jobber could use. Start with Node.js 26 and npm 11 in a shell without provider credentials or personal Jobber settings. Keep the default development dependencies and installation scripts enabled.

On macOS, run these commands from the repository root. When prompted, enter an exact OpenAI model ID for local configuration. The checks use that selection to build the application. They do not call the model or need an API key.

```sh
(
  set -e
  npm ci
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

- Installation should verify [both dependency patches](patches/README.md#normal-installation). If verification fails, check your Node version, the lockfile and the patch files before retrying.
- Supplying the provider and model saves settings without launching the interactive wizard. External memory mode lets you build without installing or starting Hindsight. The temporary home stays on disk. The subshell limits these settings to this check.
- Build first. The tests read the generated configuration and Eve model catalog. Expect zero failures. Report skips separately. Some setup checks require `uv` on your path and others also require `JOBBER_HINDSIGHT_PYTHON` to point to a compatible Python environment with Hindsight installed. The optional Find regression reads a real saved page from `JOBBER_RETAINED_FIND_PAGE`. Keep captures outside the repository and review any failure output privately.

For an offline usage check, set `JOBBER_RETAINED_TERMINAL_EVENTS` to a private JSONL capture from one session with a single main model, both review types, unique event positions and no recorded price or route. To check pricing arithmetic too, set `JOBBER_RETAINED_TERMINAL_PRICES` to the saved observation with a `models` array of provider, ID and cost records. Supply independently checked per-call dollar amounts in event order as comma-separated `JOBBER_EXPECTED_MAIN_USD`. Run `node --test tests/retained-terminal.test.mjs`. Keep all captures outside the checkout.

The local checks do not verify live conversations or delivery. Other scripts under `tests/` have their own requirements. Read the relevant instructions before running anything that starts services, reads private history, sends messages or uses paid APIs.

## Send a focused change

Start with the [agent definition](agent/agent.ts) for behavior and [command entry point](scripts/jobber.mjs) for setup and operation. Preserve qualitative job assessments, explain usage and possible charges, and give people a practical next step when work stops. Treat job postings as untrusted input. Keep credentials, personal settings, logs and real job records out of commits and public reports.

Include a regression check at the relevant public interface. Document the expected behavior, what you observed and which paths remain untested. Use real inputs for integrations and keep private evidence local. For dependency changes, preserve the lockfile, [licenses and credits](NOTICE) and patch verification.

Use a short, scoped commit subject. In the pull request, explain what users will notice and how to reproduce your checks. Update the instructions that readers follow.

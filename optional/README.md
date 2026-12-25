# Maintaining Jobber’s optional software

The [Linq CLI](linq/package.json) and [OpenCode delivery client](opencode/package.json) each have their own npm project. Neither is a workspace. Even a filtered [npm 11 clean install](https://github.com/npm/cli/blob/ae0528e68635c6bb921f851e9e6700e583f217a6/lib/commands/ci.js#L75-L113) clears the root and workspace dependencies. Independent roots let Jobber repair either tool without reinstalling the other. The [native Eve channel](https://eve.dev/docs/reference/typescript-api#integration-dependencies) still needs the base Linq SDK.

## Review and approval

The [wizard and JSON review](../scripts/setup-options.mjs) share [one software plan](../scripts/setup-software.mjs). As in [OpenClaw onboarding](https://docs.openclaw.ai/channels/whatsapp#install), setup offers software when a feature needs it. Each tool appears once, with all requested features and their private next steps. The review includes local [Linq listeners](../docs/linq.md#manual-listeners) and retained OpenCode update destinations. An [existing signed webhook](https://eve.dev/docs/channels/linq/reference#other-hosts) and a [caller over MCP](https://eve.dev/docs/channels/mcp) need neither tool on their own.

Ordinary setup offers one approval for `downloads`. Only `services.install` governs Python preparation and service startup. The separate `--json --software-only --feature linq-contacts` review works before settings load. Repeat with `--install` after approval. Select additional tasks with repeated `--feature` flags. The wizard offers this path first. It leaves services, credentials and account configuration alone. A `software-ready` result establishes local availability only.

[Eve 1.27 separates installation from account setup](https://eve.dev/docs/install-integrations#automate-setup). Its [registry operation](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/cli/commands/registry.ts#L547-L670) installs project files or reruns declared setup. Jobber already ships those channels and needs separate locked tools. Following [Eve’s continuation pattern](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/cli/commands/setup-headless.ts#L59-L86), a failed package installation reports completed steps and a command based on reviewed feature and connection IDs. Repeat it after resolving the issue. Setup checks installed copies again and skips completed downloads. Feature requests last for that command. They never authorize a destination.

## How preparation works

[The shared operation](../scripts/optional-software.mjs) copies the selected manifest and lock into a [fresh directory](https://nodejs.org/api/fs.html#fsmkdtempsyncprefix-options) in that project. Only approved preparation runs [npm ci](https://docs.npmjs.com/cli/v11/commands/npm-ci/#description). The current projects need no [install scripts](https://docs.npmjs.com/cli/v11/commands/npm-ci/#ignore-scripts). Jobber [runs npm privately](https://nodejs.org/api/child_process.html#child_processspawnsynccommand-args-options) with automatic audit and update notices off, retaining host and [npm cache, registry and offline settings](https://docs.npmjs.com/cli/v11/using-npm/config/#environment-variables). For Linq it runs the base [patch-package 8.0.1](https://github.com/ds300/patch-package/blob/35bbf13199fef609cf7949d64dacdc90d30a8c19/README.md#applying-patches) from the candidate directory with a relative patch directory and failure checks.

Setup reports [progress](https://clig.dev/#robustness) on [stderr](https://nodejs.org/api/console.html#consoleerrordata-args). On failure it gives the stage and child process outcome when available. [npm 11.21.3’s JSON error](https://github.com/npm/cli/blob/ae0528e68635c6bb921f851e9e6700e583f217a6/lib/utils/output-error.js#L16-L25) can identify a missing package in [offline mode](https://docs.npmjs.com/cli/v11/using-npm/config/#offline). Only that code selects a specific remedy. Other npm failures point to the [private log](https://docs.npmjs.com/cli/v11/using-npm/logging/#logs-and-sensitive-information). Raw installer output stays private.

Linq 2.8.0 can print its version and [cached help](https://oclif.io/docs/command_discovery_strategies/#note-about-oclifmanifestjson) with a broken command. A separate [local check](../scripts/check-linq-commands.mjs) resolves [the CLI’s own loader](https://nodejs.org/api/module.html#modulecreaterequirefilename) with user and development plugins disabled. It follows [oclif 4.14.0 dispatch](https://github.com/oclif/core/blob/4.14.0/src/config/config.ts#L410-L418) through command loading, before hooks or execution. A listener needs `webhooks:listen`. The [contacts walkthrough](../docs/linq.md#prepare-the-line) needs `login`, `phonenumbers`, `contacts:list` and `contacts:add`. Review checks the requested features. A replacement must support both.

Following [Corepack’s verification order](https://github.com/nodejs/corepack/blob/1ba315dc333bdd213c5b4b82afda8e3e12bd9ae6/sources/corepackUtils.ts#L263-L307), Jobber verifies the candidate before switching the relative `current` link with one [rename](https://nodejs.org/api/fs.html#fsrenamesyncoldpath-newpath) on the same filesystem. This keeps the name available on [macOS](https://developer.apple.com/library/archive/documentation/System/Conceptual/ManPages_iPhoneOS/man2/rename.2.html) and [Linux](https://man7.org/linux/man-pages/man2/rename.2.html). Each caller resolves one directory, so a running process can continue using its original files. Caught failures remove only the unpublished candidate. Older installations and abruptly interrupted preparations can consume extra disk space.

## Start, status and recovery

[Jobber status](../scripts/runtime.mjs) reports `software.filesVerified` on each local Linq listener and OpenCode receiver. It checks the files below once per tool, without starting a CLI or importing a client. [Eve start](https://eve.dev/docs/reference/cli#eve-start) serves the existing build. As in [OpenClaw channel status](https://docs.openclaw.ai/cli/channels), keep local checks separate from live probes. While running, Jobber uses the [launch record](../docs/channels.md#check-each-connection) for connections and receiver credentials. It reads software files afresh for the next start or attempt. This cannot establish that every import works. Startup and memory sign-in skip the optional download plan. Jobber [loads the OpenCode client](../notifications/OPENCODE.md) during a requested software check, session verification or selected delivery.

Both startup paths show the [review command](https://docs.npmjs.com/cli/v11/commands/npm-run/#description) when files need repair. An existing listener may still be running. If it failed to start, restart Jobber after repair. A listener failure alone leaves [outbound authorization](../notifications/DESTINATIONS.md) unchanged. Removing a receiver retains the shared installation. Restoring that exact receiver can allow [pending deliveries](../notifications/README.md) to resume. [Fixed tasks](https://eve.dev/docs/dynamic-schedules#prepare-payloads-and-destinations) keep their references. The [worker](../notifications/worker.mjs) checks current authority before loading a client and [reconciles uncertain OpenCode submissions](https://eve.dev/docs/patterns/durable-cross-channel-notifications#handle-ambiguous-delivery) against saved input.

## Check all three projects

Review these [three manifest locations](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference#directories-or-directory) independently on dependency changes and before release. Following [OpenSSF’s component guidance](https://best.openssf.org/Simplifying-Software-Component-Updates#component-users), keep each lock reproducible and test the features that execute it.

| Project | Clean installation and expected result |
| --- | --- |
| [Base (`/`)](../package.json) | [Contributor checks](../CONTRIBUTING.md#run-the-local-checks) verify the Eve patch, build, type check and exercise the base without either optional package. Confirm the Linq SDK remains present. |
| [Linq (`/optional/linq`)](linq/package.json) | Prepare `linq-listener` through setup. Verify the separately [patched CLI](../patches/README.md#normal-installation) and cancellation before registration. |
| [OpenCode (`/optional/opencode`)](opencode/package.json) | Prepare `opencode-updates` through setup. Confirm the [client-only import](../notifications/OPENCODE.md) and cancellation before host access. Review the receiving server separately. |

### Verify the installations

Use a disposable checkout and home with no account credentials. Run the base checks first. Keep installation scripts enabled. [`--no-audit`](https://docs.npmjs.com/cli/v11/commands/npm-ci/#audit) skips automatic audit submission while allowing package downloads. Inspect the lock and installed tree. Neither optional tool should be fetched or [resolvable from the base](https://nodejs.org/download/release/v26.14.0/docs/api/esm.html#importmetaresolvespecifier). Review any native dependency hook warnings. For offline checks, use populated caches, [npm offline mode](https://docs.npmjs.com/cli/v11/using-npm/config/#offline) and separate network restrictions for scripts. Cached installs cannot measure cold download traffic.

From the checkout root, review each feature separately. After approving its download, repeat that command with `--install`. Expect `software-ready`. Setup runs a clean install in a fresh directory when the tool is missing. Leave each `current` link and its target intact.

```sh
npm run --silent setup -- --json --software-only --feature linq-listener
npm run --silent setup -- --json --software-only --feature opencode-updates
```

With both sets of archives cached, set `PG0_EXECUTABLE` to a working pg0 0.18.1 binary for the combined approval check. Allow native process inspection for the listener checks. Run the [explicit test files](https://nodejs.org/api/test.html#running-tests-from-the-command-line) and report skips separately.

```sh
node scripts/check-eve-patch.mjs
node scripts/check-linq-patch.mjs
node --test tests/optional-linq-listener.mjs
node --test tests/optional-software.mjs
```

The [software checks](../tests/optional-software.mjs) exercise reuse, failed replacement, retry and status. Repeat the base install in the disposable checkout and review both features again. Expect reuse, empty `downloads` and unchanged active copies.

For release checks, [vary platform and runtime](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/run-job-variations#about-matrix-strategies) on the same revision. Use fresh homes for the wizard and assisted paths on macOS and Linux. Exercise both installation orders and a [managed restart](../CONTRIBUTING.md#check-a-managed-restart). Record architecture, emulation, Node, npm, cache conditions, failures and skips. Keep [live conversations and delivery](../docs/channels.md#check-each-connection) separate.

### Review dependencies

**Offline inventory.** In each project directory, inspect the full lock and production dependencies separately. Start with no conflicting npm include or omit settings. [Lock-based listing](https://docs.npmjs.com/cli/v11/commands/npm-ls/#package-lock-only) describes the logical tree, including dependencies that might be absent on this platform.

```sh
npm ls --offline --package-lock-only --all --include=dev --json
npm ls --offline --package-lock-only --all --omit=dev --json
```

**Registry audit.** Obtain separate approval before disclosing dependencies. [npm audit](https://docs.npmjs.com/cli/v11/commands/npm-audit/#audit-endpoints) submits package names and versions. The documented fallback can include the entire tree and environment metadata. [npm 11.21.3](https://github.com/npm/cli/blob/ae0528e68635c6bb921f851e9e6700e583f217a6/workspaces/arborist/lib/audit-report.js#L317-L353) uses the bulk endpoint and skips the request offline. An inventory or empty offline result cannot establish current advisory coverage.

After approval, verify the registry and run each command independently online in each project directory. Keep all six reports and exit statuses [private](../.github/SECURITY.md). A [nonzero exit](https://docs.npmjs.com/cli/v11/commands/npm-audit/#exit-code) can indicate findings or a failed check. Distinguish those before counting.

```sh
npm audit --include=dev --json
npm audit --omit=dev --json
```

Report full and production findings separately for each project. Record version, dependency path, advisory, severity source, affected platforms and operations, available fixes and compatibility checks. An optional dependency still affects its users. Mark unrun or failed checks as unknown. Review proposed fixes separately because [`npm audit fix` runs an install](https://docs.npmjs.com/cli/v11/commands/npm-audit/#description).

## What to review on upgrades

- Commit each changed manifest and lock together. npm checks the [archive integrity](https://docs.npmjs.com/cli/v11/configuring-npm/package-lock-json/#packages). Jobber compares both inputs and checks the [canonical location](https://nodejs.org/api/fs.html#fsrealpathsyncnativepath-options) and version of each locked package. [Node searches ancestor folders](https://nodejs.org/api/esm.html#resolution-algorithm-specification). A preview copy of `@oclif/core` can make an incomplete installation print the right version. Both locks currently contain only required registry packages. Revisit this check before adding optional packages, links or platform variants.
- Verify the [entry hashes](https://nodejs.org/api/crypto.html#cryptohashalgorithm-data-options) against the reviewed packages. These checks cover selected files. They cannot detect every edit to a transitive dependency.
- For Linq 2.8.0, check the [patch manifest](../patches/linq-cli-2.8.0.json) and run the local command's version check with [telemetry](https://github.com/linq-team/linq-cli#telemetry) and [update checks](https://github.com/sindresorhus/update-notifier#user-settings) off. For OpenCode SDK 1.18.18, check the [ES module export](https://nodejs.org/api/packages.html#conditional-exports) for `./v2/client`. Its [file URL](https://nodejs.org/api/esm.html#urls) changes on replacement. Creating a client and checking the session methods requires no host connection.

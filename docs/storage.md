# Managed storage ownership

Jobber starts PostgreSQL through pg0 before starting local memory and the scheduler. It records the PostgreSQL process before preparing the databases. The named instance is `jobber`. Keep its [database credentials](#postgresql-password-and-recovery) with its data.

Managed Hindsight uses the `hindsight` database with pgvector. The scheduler uses `jobber_scheduler` on the same server. Database names separate migrations and data. Roles and outages still span the cluster. External Hindsight owns its API and storage independently. Changing memory mode leaves the local scheduler database in place. See [scheduler lifecycle](../scheduling/RUNTIME.md).

## Upgrading Eve

Stop Jobber and preserve the checkout, home, PostgreSQL data and [local Workflow state](https://eve.dev/docs/guides/deployment/workflow-worlds#use-the-local-world) together before upgrading. Keep custom storage paths with this backup. Follow [Eve’s self-hosted upgrade guidance](https://eve.dev/docs/guides/deployment/self-hosted-operations#upgrade-a-self-hosted-agent). Test a private copy before relying on recovery.

Restarting the same release can resume a retained session. Changing releases can leave a [stranded session](https://eve.dev/docs/concepts/execution-model-and-durability#stranded-sessions). In an isolated upgrade from 1.11 to 1.27, MCP still read an earlier cancelled turn. Sending to that invocation returned a conflict. Start a new conversation explicitly. Do not assume earlier work will resume or resend an uncertain request.

Keep the application name, schedule collection and scope stable. Changing any of them changes the storage namespace. [New schedule payloads](../scheduling/NOTIFICATION-POLICY.md) can contain fields an older release rejects. Reverting package versions alone cannot restore an earlier state.

## Paths and access

Keep the checkout and `JOBBER_HOME` together across restarts. The home defaults to `~/.jobber`. Changing this setting alone cannot move existing state.

| Location | Contents |
| --- | --- |
| `config.json` and `.env` | Settings and plaintext private inputs |
| `connection.json` and `runtime.json` | Local authentication and service records |
| `linq-enrollment.json` and `linq-listener/` | Earlier Linq enrollment proof and managed listener records. Current selections and private fingerprints live in `config.json`. |
| `workspace/` | Working files and notification preferences |
| `workflow/` | Conversations and workflow data |
| `hindsight/pg0/` | PostgreSQL data, plaintext credentials and local installation |
| `cache/huggingface/` | CPU model files |
| `logs/` | Local service output |
| Checkout `.eve/` | Native logs, traces, and the workflow link |
| Checkout `optional/linq/` | The Linq CLI’s package files and any prepared copies. `current` selects the active copy. |

`runtime.port` selects Eve's port (default 3000, where 0 selects an available port). `runtime.workflowData` selects persistent Workflow storage, normally `~/.jobber/workflow`. Environment overrides are `JOBBER_PORT` and `WORKFLOW_LOCAL_DATA_DIR`. The launcher binds Eve 1.27's native `.eve/.workflow-data` path to that directory with a filesystem link because [this Eve version supplies its own dataDir](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/internal/nitro/host/compiled-artifacts.ts#L214-L237) and ignores the SDK variable alone. Existing native state is never overwritten: preserve and explicitly relocate it, or select it deliberately, before changing that binding. Use one running Eve server per native state directory.

HostSandbox runs as the Eve process's operating-system user. It provides no filesystem, process, or network isolation. It preserves files in `JOBBER_WORKDIR`. Eve places skills in a session directory exposed as `$EVE_SKILLS_DIR`. Jobber and its posting reviewer disable [host environment inheritance](https://eve.dev/docs/sandbox/host#environment-options) and pass only `HOME`, `PATH`, `LANG`, `TMPDIR` and `TZ` to shell tools. Eve adds its agent and skills variables. A tool that needs another setting may need separate configuration. This limits routine credential exposure. Commands still have your account's access to local files and processes.

The local connection uses a generated HTTP Basic credential. Use `npm run remote-info` for authenticated inspection. Keep the checkout and diagnostics private. Jobber leaves external services running on stop. It does not install a login service.

[Automatic recall](automatic-memory.md) and [deliberate memory](deliberate-memory.md) share a configured personal scope with [opportunity history](find-jobs.md#retained-opportunity-history). Keep `HINDSIGHT_BANK_ID` unset to preserve native bank separation. Local files alone cannot restore records that an external Hindsight service holds.

### Installation

Use a regular account on macOS or Linux. [Eve runs on the host](https://eve.dev/docs/sandbox/host). [PostgreSQL cannot initialize as root](https://www.postgresql.org/docs/18/app-initdb.html#APP-INITDB-DESCRIPTION). Allow the [process ownership checks](#timezone-independent-process-ownership) to run `ps` (on Linux, install procps if needed).

**On Windows**, run `wsl -l -v` in PowerShell and open a Linux distribution marked version 2. If you need to [install WSL](https://learn.microsoft.com/en-us/windows/wsl/install), run `wsl --install` in PowerShell as administrator, restart Windows and set up your Linux user. Run the commands below inside WSL2 with Linux tools. Keep both folders in the [Linux filesystem](https://learn.microsoft.com/en-us/windows/wsl/filesystems#file-storage-and-performance-across-file-systems). Jobber needs the computer awake and the distribution running.

Run `bash setup.sh` in your Jobber checkout. The [installer](../setup.sh) opens that copy’s wizard. Keep the folder and the [private home](#paths-and-access) it shows. To use a different private home, set `JOBBER_HOME` before setup. Choose a directory outside the checkout that only your account can access.

**Without a checkout**, the preview command needs Bash, Git and curl. It runs the [bootstrap](../install.sh) from GitHub and requires a private terminal. Check that your preview includes both scripts before using it.

```sh
(set -o pipefail && curl -qfsS https://raw.githubusercontent.com/agent-data/jobber/codex/apt584-preview/install.sh | bash)
```

Press Enter for `~/.jobber/app` (or `app` under your selected home). To use another drive, enter a new folder under an existing directory, or enter the path to your existing Jobber checkout. Confirm both paths before downloading. Removing the parent folder can erase your personal data.

**On return**, use the printed command in any folder. The installer remembers the application and home in `~/.jobber/installation`, even if you change drives. Retry a failed download with the same command. A completed download stays in place through later setup failures. Running setup again keeps the installed version and local edits.

If a saved location is missing, reconnect the drive or run `bash setup.sh` in the correct checkout with the original `JOBBER_HOME`. Check both paths before accepting the new selection. This does not migrate files. For a preview without `setup.sh`, run `npm run setup` in its existing folder.

### Private tools

Setup shows which [Node 24+ and npm](https://eve.dev/docs/getting-started) it uses. If either is missing or unusable, it offers a private copy. It checks the [direct packages](https://docs.npmjs.com/cli/v11/commands/npm-ls/#description) and the [Eve patch](../patches/README.md) before offering a base installation. With approval, [npm ci](https://docs.npmjs.com/cli/v11/commands/npm-ci/#description) replaces `node_modules` in this checkout, includes developer tools, runs install scripts and verifies the patch. Stop Jobber and preserve edits before replacing packages. A reuse check cannot detect every damaged file.

Python, memory, database and [optional Linq software](channels.md#prepare-optional-software) wait for the corresponding choices and download approval. Setup checks [installed distributions](https://docs.astral.sh/uv/pip/inspection/) and the pg0 executable offline. For a new environment, it looks for [CPython 3.12](https://docs.astral.sh/uv/reference/cli/#uv-python-find), reuses the interpreter it inspected or lets uv download Python into [private storage](https://docs.astral.sh/uv/reference/environment/#uv_python_install_dir). It checks again before installing packages into [Jobber’s virtual environment](https://docs.astral.sh/uv/pip/environments/#using-arbitrary-python-environments). Keep the base interpreter available. Setup leaves a custom `JOBBER_HINDSIGHT_PYTHON` untouched. A successful check establishes neither service readiness nor model access.

| Location in your private home | Purpose |
| --- | --- |
| `installation-tools` | Selected Node, npm and uv directories, one per line. An empty third line means no uv on the original search path. Setup restores these directories only in [Jobber’s process tree](https://nodejs.org/api/child_process.html#child-process). |
| `node/`, `uv/` | Private fallback tools if needed. No shell profile edits or system upgrades. An earlier `bin/uv` still works. |
| `python/`, `hindsight/venv/` | Downloaded base Python and the separate environment for service packages. [uv’s cache](https://docs.astral.sh/uv/concepts/cache/#cache-directory) can be shared with other projects. |

**For private tool downloads**, have curl with trusted certificates, tar with gzip, and sha256sum or shasum. The [installer](../scripts/setup-download.sh) follows the [private runtime pattern](https://docs.openclaw.ai/install/installer#private-node-recovery) with [HTTPS-only redirects](https://curl.se/docs/manpage.html#--proto-redir). It checks the archive against the pinned [Node 24.24.0 checksums](https://nodejs.org/dist/v24.24.0/SHASUMS256.txt.asc) or [Astral uv 0.14.0 asset digest](https://api.github.com/repos/astral-sh/uv/releases/tags/0.14.0) before extraction. It runs the staged binaries before moving them into place. Use one installer at a time. If verification fails, check the source, disk space and permission to run programs on the selected drive. Retry with the command shown. A conflicting private tool directory stays in place.

The private [Node build](https://github.com/nodejs/node/blob/v24.24.0/BUILDING.md#L98-L112) targets x64 and arm64 on macOS 13.5+ or Linux kernel 4.18+ with glibc 2.28+ and [libstdc++ 6.0.25+](https://github.com/nodejs/node/blob/v24.24.0/BUILDING.md#L145-L166). Private [uv builds](https://docs.astral.sh/uv/reference/policies/platforms/) cover those targets. Service packages have [separate requirements](#installation-size).

### Review and resume setup

Use the last command printed in your private terminal. It keeps your checkout and private home even from another folder. If you closed the terminal, run `bash setup.sh` in the same checkout. Restore any shell overrides needed for that installation. Keep settings, account links and logs private.

| Where setup stopped | What to do |
| --- | --- |
| Unsaved review | Enter unsaved choices again. A separate account sign-in or renewal can survive cancellation. |
| Settings saved | Fix the reported problem and reopen setup. A credential or settings write can succeed before workspace creation or downloads fail. Review the saved selection. Repeat unfinished repairs or extra software choices only. |
| Prepared | Check any remaining account permissions. Approve the build and startup when ready. Pressing Enter at startup leaves Jobber stopped. |
| Startup interrupted | Check live status before retrying. Inspect private logs and [uncertain Linq registrations](linq.md#listener-ownership). Stop an incomplete instance before rebuilding. |
| Jobber is running | Reopen setup and approve the live check to inspect services and connections without restarting. Decline to review locally. Stop Jobber before changing settings. |

Starting can [resume interrupted work](https://eve.dev/docs/guides/deployment/workflow-worlds#use-the-local-world), register listeners and resume scheduled checks and deliveries. Providers can charge for them. The [supervisor](../scripts/runtime.mjs) checks Eve, Hindsight, PostgreSQL and the scheduler. Its live [heartbeat check](../scheduling/DAILY-WAKE-UP.md) matches the saved identity and reports timing. A paused or removed heartbeat can coexist with running services. The next scheduled time is an estimate. [Test a conversation](https://eve.dev/docs/guides/deployment/self-hosting#verify-the-service) and [verify an update in its destination](channels.md#check-each-connection) separately.

The [wizard](../scripts/setup-wizard.mjs) keeps messages on the [prompt stream](https://clig.dev/#the-basics) even when output is redirected. Its [startup confirmation](https://bomb.sh/docs/clack/packages/prompts/#confirmation) defaults to No. The [installer](../setup.sh) handles recovery until [Bash exec](https://www.gnu.org/software/bash/manual/html_node/Bourne-Shell-Builtins.html#index-exec) hands control to Jobber. Closing or killing a process can interrupt the final message.

For a read-only check in the checkout, use either command.

```sh
npm run --silent setup -- --help
npm run --silent setup -- --json
```

[npm forwards flags after `--`](https://docs.npmjs.com/cli/v11/commands/npm-run/#description). The [setup command](../scripts/setup-options.mjs) handles help before [loading settings](https://nodejs.org/api/esm.html#import-expressions). It opens the wizard only when input and the [prompt stream](https://nodejs.org/api/tty.html) are terminals. This keeps [redirected commands](https://clig.dev/#interactivity) from waiting for invisible prompts. Run `npm run setup` privately for the wizard.

A successful review exits zero even when `status` is `needs-input`. Check `missing`, `services`, `software`, `downloads` and `next` before acting. Review reads the local runtime record. A live status check can contact your external memory service using its configured access.

For ordinary `--json` setup, repeat reviewed choices with `--apply` to save while stopped. This can check accounts. Declining downloads afterward keeps completed work. Approve the listed downloads with `--apply --install` and launch separately with `--start`. You can [prepare optional software alone](channels.md#prepare-optional-software) while Jobber runs. Approve custom destinations for each action because even a keyless [Hindsight server](https://eve.dev/docs/memory#hindsight) receives private content. The [contributor command](../CONTRIBUTING.md#run-the-local-checks) with only model flags writes settings directly.

If interrupted, review again. `completed` covers the current command. The next review reads saved settings and installed software. Repeat unsaved choices, including any explicit `--feature` requests. Avoid repeating completed removals. Check [uncertain Linq registrations](linq.md#listener-ownership) before retrying.

### Installation size

Review `downloads` for all software that setup needs to install. `services.install` and `services.reuse` cover Python and service packages. `software` covers the [optional Linq CLI](channels.md#prepare-optional-software). Local checks use the selected checkout. A [failed replacement](../optional/README.md#how-preparation-works) preserves the previous copy. Prior copies and interrupted installations can take extra space. An [external Hindsight service](https://eve.dev/docs/memory#hindsight) skips local memory packages and retrieval models. Both modes need pg0 for schedules.

When setup installs local Hindsight, it selects [CPU-only PyTorch packages](https://docs.astral.sh/uv/reference/settings/#torch-backend) on every platform. Jobber passes `--torch-backend=cpu` to `uv pip install` for both Torch and TorchVision. This [preview option in uv](https://docs.astral.sh/uv/guides/integration/pytorch/#automatic-backend-selection) uses PyTorch’s CPU index for these packages, even if you configured another package index. It follows [Hindsight’s CPU package choices](https://github.com/hindsightai/hindsight/blob/931ace5ed911be6e988ed388f115823eb25109f6/hindsight-api-slim/pyproject.toml#L293-L317).

If uv is missing or lacks the CPU option, setup offers [private uv](#private-tools). It reuses compatible environments and leaves previously installed GPU libraries in place. It requests [binary wheels](https://docs.astral.sh/uv/reference/cli/#uv-pip-install) for pg0, Torch and TorchVision to avoid compiling them locally.

**For new installations**, the [pg0 0.18.1 wheels](https://pypi.org/project/pg0-embedded/0.18.1/#files) require macOS 14+ on Apple silicon, macOS 15+ on Intel or Linux x64 or ARM64 with glibc 2.35+. Check Linux with `getconf GNU_LIBC_VERSION`. [Intel Macs lack the PyTorch build needed by Hindsight](https://hindsight.ai/oss/developer/installation#intel-macs). Choose an existing Hindsight service if the scheduling database is supported. On Apple silicon running Intel tools, you can instead use a native arm64 terminal, Node 24+, uv and Python 3.12. Keep the same `JOBBER_HOME` and run `npm run setup` in the checkout. Setup checks the [interpreter’s architecture](https://docs.python.org/3/library/platform.html#platform.machine) when available. Wheel availability cannot guarantee every dependency will resolve.

**Before first start**, allow several GB for the Python environment and the [uv cache](https://docs.astral.sh/uv/concepts/cache/#cache-directory). These figures cover Hindsight 1.3.1 and pg0 0.18.1 with Python 3.12. They exclude the checkout, Node packages and later model downloads. Actual network traffic and peak disk use depend on the machine and cache.

| Platform | What was measured |
| --- | --- |
| Apple silicon Mac | An existing environment retained about 2.4 GB and its uv cache about 2.3 GB. [APFS clones](https://developer.apple.com/library/archive/documentation/FileManagement/Conceptual/APFS_Guide/Features/Features.html) can share storage. |
| Linux x64 | A CPU-only install plan with uv 0.13.15 and glibc 2.35 totaled about 0.8 GB of [compressed package files](https://packaging.python.org/en/latest/specifications/pylock-toml/#packages-wheels-size). Installed size remains unmeasured. |

The [pg0 package on PyPI](https://pypi.org/project/pg0-embedded/0.18.1/#files) alone is 33.4 MB for macOS 14+ on Apple silicon or 37.9 MB for Linux x64 with glibc 2.35+. Setup can reuse an existing compatible `PG0_EXECUTABLE`. Managed [Hindsight also depends on pg0](https://pypi.org/pypi/hindsight-api-slim/1.3.1/json).

**On first start**, pg0 [extracts bundled PostgreSQL](https://github.com/hindsightai/pg0/blob/b9a5e3ad46b8beb8c66f8a30cd3e5bff78b4a96b/src/main.rs#L564-L586) and creates local data. Managed Hindsight may [fetch retrieval files](https://github.com/hindsightai/hindsight/blob/931ace5ed911be6e988ed388f115823eb25109f6/hindsight-api-slim/hindsight_api/engine/local_device.py#L97-L124). Cached [BGE](https://huggingface.co/BAAI/bge-small-en-v1.5/tree/5c38ec7c405ec4b44b94cc5a9bb96e735b38267a) and [reranker](https://huggingface.co/hindsight-ai/hs-rerank-1/tree/6bc7caf42bfcd5873ed76309cd0785cb1f550f51) snapshots totaled about 397 MB. Model choices, revisions and cache hits affect actual traffic.

**If interrupted**, [review again](#review-and-resume-setup). Setup checks which steps remain. The private wizard shows [uv progress](https://github.com/astral-sh/uv/blob/0.12.3/crates/uv/src/printer.rs#L34-L45) during installation. Keep terminal output private. Assisted setup reports [stage progress](https://clig.dev/#robustness) on stderr and keeps raw [installer output](https://nodejs.org/api/child_process.html#child_processspawnsynccommand-args-options) out of the JSON result.

### Private input

Enter credentials in a terminal you control. [Clack’s password prompt](https://bomb.sh/docs/clack/packages/prompts/#password-input) masks input but can reveal its length. A terminal controller can still read your keystrokes. For private automation, `--stdin` accepts one redirected line, like [GitHub CLI](https://cli.github.com/manual/gh_auth_login). The file remains plaintext.

[Setup](../scripts/setup-credentials.mjs) checks the [file type, owner and permissions](https://nodejs.org/api/fs.html#fslstatsyncpath-options) of the home and credential file. Use a private directory (700) and regular file (600). Setup rejects conflicting edits and compares all [parsed values](https://nodejs.org/api/util.html#utilparseenvcontent) before replacement. It [creates an exclusive sibling](https://nodejs.org/api/fs.html#file-system-flags), [flushes the file](https://nodejs.org/api/fs.html#fswritefilesyncfile-data-options) and [renames it in place](https://developer.apple.com/library/archive/documentation/System/Conceptual/ManPages_iPhoneOS/man2/rename.2.html). Readers see a complete file. A power loss can still interrupt directory updates.

### PostgreSQL password and recovery

Jobber generates a password before it starts a new cluster. Keep the entire `hindsight/pg0/instances/jobber/` directory private, including `bootstrap.password`, native `instance.json`, initialization files and the database. If you set `PG0_HOME`, the instance is under that location. Use directory mode `700` and credential file mode `600`. The credentials are plaintext. Keep pg0 output private too.

If startup reports a missing or mismatched password, check the selected home and preserve the files. Restore the matching files from your own backup while services are stopped. An older installation without a Jobber bootstrap file requires separate recovery. Jobber cannot migrate its credentials. Never invent a replacement password or remove the instance to retry.

The [launcher](../scripts/postgres.mjs) uses the following contracts.

- [pg0 0.18.1](https://github.com/hindsightai/pg0/blob/b9a5e3ad46b8beb8c66f8a30cd3e5bff78b4a96b/src/main.rs#L268-L305) stores credentials in its metadata, but [removes that file before restart](https://github.com/hindsightai/pg0/blob/b9a5e3ad46b8beb8c66f8a30cd3e5bff78b4a96b/src/main.rs#L801-L826). Jobber [generates 32 random bytes](https://nodejs.org/docs/latest-v24.x/api/crypto.html#cryptorandombytessize-callback) as URI-safe hex, flushes the credential in a [private sibling directory](https://nodejs.org/docs/latest-v24.x/api/fs.html#fsmkdtempsyncprefix-options) and publishes the directory using the rename pattern above. This follows [CWE-798 guidance](https://cwe.mitre.org/data/definitions/798.html) on unique credentials and restrictive permissions. A failed launch can reuse the file. When pg0 metadata exists, Jobber checks the saved login and [cluster configuration](https://github.com/theseus-rs/postgresql-embedded/blob/83a944841b498791eefd15677333d98ddb0355f0/postgresql_embedded/src/postgresql.rs#L142-L174) before starting.
- [PG0_PASSWORD](https://github.com/hindsightai/pg0/blob/b9a5e3ad46b8beb8c66f8a30cd3e5bff78b4a96b/src/main.rs#L86-L97) goes in the start environment. Using the native `postgres` superuser for `hindsight` avoids [pg0’s extra role and password-bearing psql arguments](https://github.com/hindsightai/pg0/blob/b9a5e3ad46b8beb8c66f8a30cd3e5bff78b4a96b/src/main.rs#L922-L992). The launcher discards start stdout and uses [native health and URI discovery](https://github.com/hindsightai/pg0/blob/b9a5e3ad46b8beb8c66f8a30cd3e5bff78b4a96b/src/main.rs#L1244-L1295). Services share superuser access. Local processes with account access can inspect environments. The [password authentication method](https://www.postgresql.org/docs/18/auth-password.html) sends plaintext over loopback.
- The initializer can leave a [password file in temporary storage or the working directory](https://github.com/theseus-rs/postgresql-embedded/blob/83a944841b498791eefd15677333d98ddb0355f0/postgresql_embedded/src/settings.rs#L69-L83). Both [TMPDIR](https://doc.rust-lang.org/std/env/fn.temp_dir.html) and the child working directory point inside the instance. The synchronous launcher sets a [process-wide creation mask](https://nodejs.org/docs/latest-v24.x/api/process.html#processumaskmask) of `077` for native start and restores it on return or error.

For the [storage integration check](../tests/postgres.mjs), use private disposable `HOME` and `TMPDIR` directories, an absolute `PG0_EXECUTABLE` and a disposable copy of the PostgreSQL installation at `PG0_INSTALLATION_DIR`. Run `node --test tests/postgres.mjs`. It starts and stops real local clusters and leaves test files under `TMPDIR`.

## Contracts and implementation choices

- The [bootstrap](../install.sh) resolves the [preview ref](https://github.com/git/git/blob/v2.39.5/Documentation/git-ls-remote.txt#L45-L54) once. It checks [curl’s exit status](https://curl.se/docs/manpage.html#--fail) before running the installer at that commit. The installer [fetches the full commit ID](https://github.com/git/git/blob/v2.39.5/Documentation/pull-fetch-param.txt#L23-L36) and [checks it out detached](https://github.com/git/git/blob/v2.39.5/Documentation/git-checkout.txt#L59-L70). This avoids a moving branch between requests. Like [Hermes](https://github.com/NousResearch/hermes-agent/blob/1261676a9f96ed9251117f53439177242f39067b/scripts/install.sh#L979-L1064), Jobber stages beside the destination and checks the checkout before moving it into place. Run one installer at a time.
- Bash reads the piped [command group](https://github.com/apple-oss-distributions/bash/blob/main/bash-3.2/doc/bash.1#L613-L624) before reopening [the controlling terminal](https://github.com/NousResearch/hermes-agent/blob/1261676a9f96ed9251117f53439177242f39067b/scripts/install.sh#L1251-L1269). Setup needs interactive input and stderr, even with redirected stdout. [Quoted commands](https://github.com/apple-oss-distributions/bash/blob/main/bash-3.2/doc/bash.1#L7295-L7301) keep paths containing spaces usable.
- The [location file](../setup.sh) holds three lines of data, the absolute application path, absolute private home and either `downloading` or `installed`. The last field describes only the source checkout. Setup replaces the file through a private sibling and checks owner permissions ([macOS](https://github.com/apple-oss-distributions/file_cmds/blob/main/stat/stat.1#L360-L378), [Linux](https://github.com/coreutils/coreutils/blob/v9.5/src/stat.c#L1713-L1716)). Retaining both paths protects [local workflow state](#upgrading-eve). Jobber already has an agent, so [Eve project creation](https://eve.dev/docs/getting-started#create-a-project) would target the wrong operation.
- Run `python3 tests/install-pty.py` from a prepared, committed Git checkout to exercise both commands. The [terminal test](../tests/install-pty.py) substitutes local Git and file URLs for the public transports. It tests setup entry and recovery with installed dependencies. It cannot verify GitHub availability, a new host or live service behavior.

- [Hindsight 1.3.1](https://github.com/hindsightai/hindsight/blob/931ace5ed911be6e988ed388f115823eb25109f6/hindsight-api-slim/hindsight_api/engine/memory_engine.py#L3167-L3184) uses the supplied PostgreSQL URI and skips its own embedded launcher. The [official external PostgreSQL mode](https://hindsight.ai/oss/developer/installation#run-with-external-postgresql) requires an existing database and pgvector. Hindsight retains its own migrations and CPU configuration; existing `HINDSIGHT_API_SKIP_LLM_VERIFICATION=true` avoids its startup inference probe.
- Native [pg0 0.18.1 start](https://github.com/hindsightai/pg0/blob/b9a5e3ad46b8beb8c66f8a30cd3e5bff78b4a96b/src/main.rs#L790-L960) preserves data, checks a running instance and writes metadata. Jobber carries the existing custom data directory into that command and reads actual assigned port/process afterward. It never adopts a separately running instance. Native start's warning-only provisioning is followed by real database/extension operations; exit zero alone is not readiness.
- PostgreSQL [CREATE DATABASE](https://www.postgresql.org/docs/18/sql-createdatabase.html) cannot run in a transaction. The existing runtime-operation lock serializes the catalog check and ordinary creation using the standard template, followed by readback. [node-postgres Client.end](https://node-postgres.com/apis/client#clientend--promisevoid) closes the short preparation connection in `finally`. No custom migration manager or queue is introduced.
- Stop closes owned Eve/Hindsight processes first, then calls the selected native pg0 binary and checks its exit code. [Python Pg0.stop](https://github.com/hindsightai/pg0/blob/b9a5e3ad46b8beb8c66f8a30cd3e5bff78b4a96b/sdk/python/pg0/__init__.py#L257-L263) discards that status; the [native stop](https://github.com/hindsightai/pg0/blob/b9a5e3ad46b8beb8c66f8a30cd3e5bff78b4a96b/src/main.rs#L1121-L1171) uses PostgreSQL's fast checked shutdown. This follows PostgreSQL's [package-owned shutdown guidance](https://www.postgresql.org/docs/18/server-shutdown.html). Saved old receipts remain usable through their existing recorded database identity; configuration/history is not rewritten.
- The single Node native-CLI path honors `PG0_EXECUTABLE` directly, without Python or a local Hindsight API. Otherwise, compatibility discovery uses the existing selected Python environment only to locate the pinned wheel's [included binary](https://github.com/hindsightai/pg0/blob/b9a5e3ad46b8beb8c66f8a30cd3e5bff78b4a96b/sdk/python/pyproject.toml#L32-L40) through [distribution metadata](https://docs.python.org/3.12/library/importlib.metadata.html), with uv offline and no Hindsight import. Node [spawnSync](https://nodejs.org/api/child_process.html#child_processspawnsynccommand-args-options) captures native diagnostics. A nonzero status produces a visible error. The [WHATWG URL API](https://nodejs.org/api/url.html#the-whatwg-url-api) removes URI userinfo from native error text. No installer, credential broker or second lifecycle implementation is added.

### Timezone-independent process ownership

The shared `scripts/process-identity.mjs` reads the existing native PID, process group and creation time. Apple adv_cmds **235** defines [`lstart` as a strftime date](https://github.com/apple-oss-distributions/adv_cmds/blob/855befe52ce338cb1dade0c53735a4a9163afb2d/ps/ps.1#L292-L296). Its [implementation](https://github.com/apple-oss-distributions/adv_cmds/blob/855befe52ce338cb1dade0c53735a4a9163afb2d/ps/print.c#L649-L660) formats kernel start seconds through `localtime` and `%c`, after [loading the caller's locale](https://github.com/apple-oss-distributions/adv_cmds/blob/855befe52ce338cb1dade0c53735a4a9163afb2d/ps/ps.c#L214-L219). Thus a change in the inspecting timezone can change the string without changing the process.

New identity reads give only the `ps` subprocess `TZ=UTC0` and `LC_ALL=C`, and record `startTimeZone: "UTC"`. This applies the native [timezone](https://developer.apple.com/library/archive/documentation/System/Conceptual/ManPages_iPhoneOS/man3/tzset.3.html) and [locale](https://developer.apple.com/library/archive/documentation/System/Conceptual/ManPages_iPhoneOS/man3/setlocale.3.html) controls at the formatting boundary. Node **26.14.0** supports a [child-specific environment](https://github.com/nodejs/node/blob/v26.14.0/doc/api/child_process.md#L675-L692); the caller and service environments are unchanged. Canonical formatting preserves the existing ownership comparison without a native extension, replacement process manager or application-wide timezone change. The recorded executable remains diagnostic; PID selection plus group/start equality remain the checks, with native one-second precision and the existing inspect-to-signal race, not a new atomic process handle.

Eve, Hindsight, the scheduler worker, operation locks and PostgreSQL all use this helper. Native pg0 still discovers the database; the runtime captures the process named by `postmaster.pid` and checks its recorded identity before native stop. Scheduler lifecycle timestamps remain separate UTC ISO timestamps, with their existing PID/start-interval check.

Unmarked legacy receipts retain their original environment-dependent comparison. They are never guessed to be UTC, silently converted, or weakened to PID-only ownership. A mismatch reports that ownership cannot be verified. For an installation whose original timezone is independently known, stop the old runtime under that verified timezone, preserve its receipt, then start the updated runtime to capture new UTC identities. If the original timezone is unknown, this change does not infer it. Existing stopped receipts/history need no migration.

Each check still uses one synchronous native process query, with no additional requests, polling or services. Environment copying/serialization costs O(E) bytes/work for environment size E; captured output costs O(P) for its single identity line P. Native ps work is unchanged. The three-test runner's measured maximum RSS was 60,424,192 bytes, not aggregate service memory. Receipt growth is one small timezone field per identity.

### Shutdown verification failures

The scheduler connection check is evidence about a live database, not a condition for stopping managed memory and storage. In pg 8.23.1, [connect rejects on failure](https://github.com/brianc/node-postgres/blob/0980cefebe0ae461da8883703be049fe13ca96cf/packages/pg/lib/client.js#L232-L247); the [client contract](https://node-postgres.com/apis/client#events) also identifies query/disconnect failures. The check covers URI resolution, connection and query errors, and attempts [client.end](https://github.com/brianc/node-postgres/blob/0980cefebe0ae461da8883703be049fe13ca96cf/packages/pg/lib/client.js#L799-L835) in finally whenever a client was constructed. An unavailable check leaves `scheduler.connectionsRemaining: null`; only an actual successful zero query writes 0.

After a check failure, the runtime still attempts memory and native PostgreSQL cleanup in their existing order. Each failure is retained by stage in the runtime receipt; the command rethrows the original error or standard [AggregateError.errors](https://tc39.es/ecma262/multipage/fundamental-objects.html#sec-aggregate-error-objects) for several failures. This follows the language's [resource-disposal pattern](https://tc39.es/ecma262/multipage/abstract-operations.html#sec-disposeresources): continue cleanup while retaining earlier failures. The implementation keeps explicit steps because these are previously launched process owners with receipts, not lexical resources acquired by this command. No generic lifecycle framework is added. A memory/storage cleanup failure leaves state incomplete; successful cleanup can record stopped while the command still fails for the earlier verification/worker error. A receipt-write failure is also reported without masking earlier errors. Existing process-identity checks, native shutdown policies and external ownership are unchanged.

The correction adds O(E) space for E small error records across this fixed set of shutdown stages, plus their text/stack bytes. It adds no service requests, polling interval, concurrency, retries or timeout to the healthy path. Native waits and the existing activity query still dominate wall time. A client-end or ownership failure has not been injected; their propagation follows the cited contracts and source, not a fabricated failure test.

Startup adds a fixed number of small metadata queries and subprocess invocations, O(1) application state and bounded metadata buffers. Native database creation costs template-copy/WAL work; Hindsight model loading, PostgreSQL buffers and existing migrations remain the dominant resource work. No resource cap, timeout, retention change or user restriction is introduced.

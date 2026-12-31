# Check both installation paths

Use these checks to review a committed candidate. For your own installation, start with [Installation](../README.md#installation).

## Test the README with a local mirror

Use a disposable Git checkout and an ordinary account without provider credentials. Leave `JOBBER_TEST_MANAGED` unset. You need Bash, curl, Git, [native ps](storage.md#installation), Node 24 or later, npm 11 and Python 3.9 or later. Allow process inspection and enough [temporary space](storage.md#installation-size). Apply separate network restrictions to scripts when needed.

Prime the npm cache in this checkout with `npm ci --include=dev --no-audit --no-fund` if it lacks packages for this host. This can download packages, replace dependencies and run install scripts. Run both [installation checks](../tests/install-pty.py) together or use [individual test names](https://docs.python.org/3/library/unittest.html#command-line-interface) for a focused rerun.

```sh
python3 -u tests/install-pty.py Install
```

The `Install` suite includes a separate cancellation check with an existing shell profile. Both routes default to 80 × 24 terminals and start without installed dependencies in fresh copies of the same commit. Repeat with `JOBBER_TEST_COLUMNS=60 NO_COLOR=1` and check color separately with `FORCE_COLOR=1` and `NO_COLOR` unset. Look for the following results.

- Help, blank Enter and cancellation leave the installation untouched. One **Install** runs a real [offline npm installation](https://docs.npmjs.com/cli/v11/using-npm/config/#offline) and verifies the [Eve patch](../patches/README.md).
- Enter leaves provider selection and the [account retry](storage.md#private-input) open. Space and Enter confirm each choice. Check the order from chat model through existing memory service, agent-data, startup preferences, Messaging and Assistants. Enter skips extras. Adding **Other MCP app** changes the summary. Cancelling drops this unsaved draft. A separate local memory installation saves before downloading. Confirmed choices survive cancellation.
- An independent login shell runs the printed full command and checks the suggested PATH change. Choose **Save and finish later**, return from another folder and save for later again. The settings, private inputs and notification preferences stay byte-for-byte identical. Services stay stopped.

The [uninstall checks](../tests/uninstall.py) compare paths, file identities, sizes, modes and modification and change times before and after both previews and declined removals. Include a checkout outside the private home. The download case checks owner edits, ignored content, private permissions, workflow links, a nested repository and a second installation sharing the same checkout. Separate clean downloads exercise a stash and a local commit, including returning to the original detached revision. Review the [ownership rules](storage.md#uninstall-preview) if any path differs.

Check the transition from package verification through **Resume setup** to **Model provider**. A successful return should skip installation and omit an empty warnings section. Check the short and full commands, marked choice and key hint. For a plain display, start the installer with `NO_COLOR=1 ACCESSIBLE=1` and `FORCE_COLOR` unset. The [provider walkthrough](../tests/wizard-pty.py) also checks redirected stdout.

The checkout case distinguishes a missing direct package, damaged release files and a missing installed Eve output. Only installed files warrant a replacement offer. It retries after missing tools with the command added, skipped or occupied. [Reselecting a moved private home](storage.md#installation) preserves the old absolute paths. Check the Python recovery message and stopped status before proceeding. Both entries check that the [setup skill](../skills/jobber-setup/SKILL.md) links resolve and confirm that returning to the wizard leaves the location and tool records untouched. The pipe case interrupts a real Git transfer and checks recovery, preserved edits and a missing drive. A second interruption uses an empty offline package cache. Check the reported cause and log path, repeat with logs disabled, then retry with a populated cache. The downloaded directory identity and original revision should survive preparation. Choosing an existing checkout through the pipe records a supplied copy. Compare the [installation record](storage.md#contracts-and-implementation-choices) with the actual launcher and checkout. Keep [optional software repair](../optional/README.md#verify-the-installations) and [additional connections](../CONTRIBUTING.md#check-a-managed-restart) separate.

For the separate ChatGPT launcher guidance check, run `python3 -u tests/install-pty.py AccountHelp` in the disposable checkout after `npm ci`. It checks the sign-in instructions and refusal with closed input. The hosted checkout job selects [all checkout cases](https://docs.python.org/3/library/unittest.html#cmdoption-unittest-k), including this check.

The test runs the committed README commands with [pipeline failure reporting](https://www.gnu.org/software/bash/manual/html_node/Pipelines.html) in the test shell. An empty download can otherwise leave Bash with a successful exit. Check both the transfer and the first wizard prompt. Like [Hermes’ installer check](https://github.com/NousResearch/hermes-agent/blob/4f19896848cf7d09d934ec99c12f1c2e6c7de6ec/.github/workflows/install-e2e-run.yml#L8-L23), it redirects Git to a temporary mirror with [insteadOf](https://git-scm.com/docs/git-config#Documentation/git-config.txt-urlltbasegtinsteadOf). Git accepts [file transport only](https://git-scm.com/docs/git#Documentation/git.txt-GITALLOWPROTOCOL). Only the raw-file origin changes in the bootstrap. A [controlling terminal](https://docs.python.org/3/library/pty.html#pty.fork) allows real piped setup. A [detached process](https://docs.python.org/3/library/subprocess.html#subprocess.Popen) checks the no-terminal handoff. Controlled PATH tests avoid system [login profiles](https://manpages.debian.org/bookworm/bash/bash.1.en.html#INVOCATION) that can override the path under test.

## Check startup through the installed command

**This separate check runs real services and a scheduler.** Use an isolated account, a fresh directory outside any checkout, no working keys or notification accounts and at least 15 minutes before the next four-hour UTC boundary. Leave the [default managed address](managed-memory.md) `127.0.0.1:8888` free for both runs. The clean shell has no address override. Export these absolute paths in the test shell.

- `JOBBER_HINDSIGHT_PYTHON` points to an isolated Python environment with [managed Hindsight](managed-memory.md) and pg0 already installed. Keep uv on PATH.
- `HF_HOME` points to an isolated cache with [both CPU retrieval models](storage.md#installation-size) under `hub`. Use a separate `PG0_INSTALLATION_DIR` for cached PostgreSQL binaries if available.
- For a disconnected build, set `JOBBER_TEST_CATALOG` to a real retained Eve model catalog. The test seeds [Eve 1.27’s build cache](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/compiler/model-catalog.ts#L38-L82) in the new checkout. Otherwise the build can fetch a public catalog.

```sh
checks=$(mktemp -d "${TMPDIR:-/tmp}/jobber-check.XXXXXXXX") &&
  JOBBER_TEST_MANAGED="$checks" python3 -u tests/install-pty.py Install.test_checkout Install.test_pipe
```

Each entry uses local form inputs and [Node’s proxy settings](https://nodejs.org/api/http.html#built-in-proxy-support) to exercise a refused account check without sending credentials to a provider. It continues unchecked, starts managed services, opens a single idle conversation and resumes it from a clean shell. Both removal previews and declining removal leave the process identities, login, selected settings and credential files unchanged. The [managed restart check](../tests/local-operation.mjs) verifies the same empty session, with [Hub downloads disabled](https://huggingface.co/docs/huggingface_hub/package_reference/environment_variables#hfhuboffline). No user turn, generation, search or live message is part of this test. Another process can still take the chosen loopback port before launch.

The installed command runs from outside the application without a home override using [Node’s child environment and working directory](https://nodejs.org/api/child_process.html#child_processspawnsynccommand-args-options). Check that the same four processes survive a repeated start and closing the terminal chat. A deliberate restart should preserve the active heartbeat and idle session. Attempting chat while stopped must leave services stopped. Repeat with the [paused heartbeat check](../scheduling/DAILY-WAKE-UP.md) separately.

Each [startup log check](../tests/hindsight-startup-log.mjs) looks for [embedding](https://github.com/hindsightai/hindsight/blob/931ace5ed911be6e988ed388f115823eb25109f6/hindsight-api-slim/hindsight_api/engine/embeddings.py#L446-L455) and [reranking](https://github.com/hindsightai/hindsight/blob/931ace5ed911be6e988ed388f115823eb25109f6/hindsight-api-slim/hindsight_api/engine/cross_encoder.py#L419-L452) on CPU. A reused Python environment skips installation. Separately check a fresh install with [uv’s `--torch-backend=cpu`](https://docs.astral.sh/uv/reference/settings/#torch-backend). [Inspect installed packages](https://docs.astral.sh/uv/pip/inspection/) for unnecessary accelerator dependencies. Apple silicon requires [MLX and Metal](storage.md#installation-size) even when both models run on CPU.

To check [startup progress](storage.md#timezone-independent-process-ownership) in a second terminal, use the same isolated environment, checkout and `JOBBER_HOME` during a managed start. While memory loads, run [`python3 tests/wizard-pty.py starting`](../tests/wizard-pty.py). Status, chat and setup should all ask you to wait. A completed launch requires a fresh status check. In a separate interruption trial, end only the test launcher before readiness. Expect `incomplete` and inspect the logs before retrying. Verify the original schedule and saved settings survive recovery.

Keep the two workspaces and logs private. After a completed run each entry directory contains `wizard.log`, `operation.log` and the test account's `user` directory. If interrupted, set `HOME` to that **test** directory in a clean shell. Verify the reported home with `"$HOME/.local/bin/jobber" status`, stop that installation if needed and confirm shutdown before retiring its workspace. Use a new directory for another run.

## Keep and return

Run `python3 -u tests/install-pty.py Install.test_pipe_retained` with the same offline cache as the installer checks. [The walkthrough](../tests/retain.py) changes a file at the confirmation question, removes a clean download, cancels reinstall, takes the folder offline, checks a replacement at the same path, interrupts a real transfer and returns to the same settings.

For an isolated managed check, use the prerequisites above, one new `JOBBER_TEST_MANAGED` directory and one route at a time. Set `JOBBER_TEST_PG0` to the absolute path of the selected wheel’s pg0 executable. Run `python3 -u tests/install-pty.py Install.test_checkout` with a retained catalog. The driver copies pg0 next to the disposable home and uses that copy for this run. An existing catalog under a downloaded app can protect that folder during removal. Use a clean download with no inserted files when checking deletion of the application.

This opt-in check replaces the ordinary restart leg. It withholds the copied executable during confirmed uninstall and restores it even if an assertion fails. Compare the reported scheduler, Eve and managed Hindsight exits with their process IDs. Check for manual startup, unverified scheduler connections and unverified PostgreSQL shutdown. Verify that PostgreSQL alone stays up and both failures survive in the private runtime record. Check the [removal and recovery instructions](storage.md#removing-jobber) even if the local guide disappears. Retry through the same launcher. Check scheduler closure and zero clients, retained credentials, session storage, cancellation and a stopped runtime at the startup question. Approve startup before the next four-hour boundary. Verify the original settings, live schedule and empty terminal session, no delivery attempts and a final normal stop. Keep real login registration and provider checks separate.

## Full removal and fresh setup

In the [disposable mirror environment](#test-the-readme-with-a-local-mirror), run `python3 -u tests/install-pty.py Full`. The checkout takes the interactive choice and the download uses `--full`. Both prepare local MCP Events commands without launching a host. Check that [the terminal test](../tests/uninstall.py) removes the prepared commands and saved keys, preserves the separate copy and skill, then reaches **Model provider** through the same installer.

Repeat with [the managed environment](#check-startup-through-the-installed-command) in a new directory. This starts real services and a scheduler. Check all four original processes exit and the Workflow store, generated settings, logs and local database disappear. A preloaded catalog protects the existing cache. Without a preloaded catalog an offline build can report [missing model metadata](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/compiler/build-manifest.ts). The full removal check allows that warning alone after verifying the actual diagnostics. Review [manual cleanup](uninstall.md#manual-cleanup) against the surviving paths. Keep live sign-out, real assistant registrations and managed listener verification for an owner-led trial.

## Record each target separately

The [hosted matrix](../.github/workflows/install.yml) runs only the local mirror checks, with independent [jobs](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/run-job-variations) on [Ubuntu and macOS runners](https://docs.github.com/en/actions/reference/runners/github-hosted-runners). It uses [read-only access and pinned actions](https://docs.github.com/en/actions/reference/security/secure-use). Pull requests targeting the preview normally test a [merge commit](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request). [Manual dispatch](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow) requires the workflow on the default branch.

For every row, report **checkout and pipe independently**. Include UTC date, commit and tree, OS and architecture, native or translated execution, tool versions, cache conditions, completed stages and cleanup. Mark each stage passed, failed or unverified. Give a reason and next action for gaps. Keep paths, session IDs, transcripts and account details private.

| Host | Candidate checks | Additional evidence |
| --- | --- | --- |
| Apple silicon Mac | Installation and managed restart | Record CPU execution and package inventory separately. |
| Intel Mac | Installation with external memory selected | Connect an actual existing Hindsight service. The local PyTorch dependency is unavailable. |
| Linux x64 and ARM64 | Installation and managed restart on each native architecture | Record glibc and VM or physical host. Report emulation separately. |
| Windows with WSL2 | Both installs inside the Linux distribution | Verify the Windows host and distribution lifecycle below. |

### Windows with WSL2

Use a real Windows host. In PowerShell record the Windows build, [WSL version and distribution](https://learn.microsoft.com/en-us/windows/wsl/basic-commands) with `wsl --version` and `wsl -l -v`. Check for version 2. Use an ordinary Linux account and the [Linux filesystem](https://learn.microsoft.com/en-us/windows/wsl/filesystems#file-storage-and-performance-across-file-systems) for both runs.

Start a fresh supervised trial. Verify Jobber inside Linux with `jobber status`. In PowerShell check the same [localhost](https://learn.microsoft.com/en-us/windows/wsl/networking#accessing-linux-networking-apps-from-windows-localhost) port using [Invoke-WebRequest](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.utility/invoke-webrequest?view=powershell-5.1). Expect HTTP 200 from [Eve health](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/eve-channel/index.ts#L227-L250).

```powershell
$port = Read-Host "Eve port shown by jobber status"
(Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$port/eve/v1/health").StatusCode
```

With the owner's consent, test browser sign-in. Close the last terminal. Check distribution state and Windows access **before** running another Linux command that could wake it. Repeat around sleep, shutdown and reboot only when the owner can interrupt other work. After explicit restart, compare the saved schedule and session. [Systemd services alone do not keep WSL alive](https://devblogs.microsoft.com/commandline/systemd-support-is-now-available-in-wsl/).

### Publication and owner trials

Try the [assistant request](mcp.md#get-help-installing-jobber) for a new install, an existing checkout and a return. Expect one command for the selected host, including the WSL2 terminal on Windows. Keep sign-in and grants in the owner’s terminal. Project links alone cannot demonstrate assistant invocation.

For an independent walkthrough, follow both instructions from scratch. Change a choice, pause and resume from a fresh terminal. Check the [connection order](channels.md#check-each-connection), startup progress, private pairing or explicit deferral, and final instruction. In a disposable assistant profile, verify the saved entry, optional skill and current tools separately. Reopen the same installation after an interrupted registration. Confirm a matching entry stays untouched when only the skill remains. Keep service identities and the heartbeat stable when adding an assistant.

After publication repeat both README commands without local rewrites. Check the served bootstrap and installed commit. Separately try the [assistant request](mcp.md#get-help-installing-jobber) without an installed skill.

[Eve service readiness](https://eve.dev/docs/guides/deployment/self-hosting#verify-the-service) leaves model access, search and delivery unverified. Have the owner [check each connection](channels.md#check-each-connection) and actual transport, try a search and follow-up in one conversation, then request a scheduled update after restart. Check for exactly one visible copy there and none elsewhere. Report saved intent, provider acceptance and observed receipt separately.

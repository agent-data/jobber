# Use Jobber in a terminal

## Return from any folder

During [installation](storage.md#installation), accept the offer to add `jobber` for your account, or skip it and keep the full command setup prints. On Windows, open the same WSL2 distribution. Run `command -v jobber` in a new Bash or Zsh terminal. If setup installed the command and lookup shows your `~/.local/bin/jobber`, try `jobber status`. Check the private home and service state before continuing.

| Task | From any folder | From the checkout with the original tools and `JOBBER_HOME` |
| --- | --- | --- |
| Review or finish setup | `jobber setup` | `npm run setup` |
| Start an existing build | `jobber start` | `npm run start` |
| Stop background work | `jobber stop` | `npm run stop` |
| Check services and schedules | `jobber status` | `npm run status` |
| [Preview uninstall](storage.md#uninstall-preview) | `jobber uninstall --dry-run` | `./scripts/jobber uninstall --dry-run` for the selected installation |
| [Remove software and keep data](storage.md#removing-jobber) | `jobber uninstall` | `./scripts/jobber uninstall` |
| [Review full removal](uninstall.md) | `jobber uninstall --full` | `./scripts/jobber uninstall --full` |
| Open a new chat | `jobber` | `npm run connect` |
| Repair optional software | `jobber setup --software-only` | `npm run setup -- --software-only` |

Run `jobber -h` or `jobber --help` to see these commands and the session options.

**Startup can resume scheduled work and deliveries and incur charges.** Checking status or trying to chat leaves a stopped installation stopped. If setup is incomplete, run `jobber setup`. If services are only partly running, check `jobber status` and the private logs before stopping or retrying.

**If the command is missing**, use the full path setup printed. For an installed command, try `"$HOME/.local/bin/jobber" status`. To enable it in the current shell, run `export PATH="$PATH:$HOME/.local/bin"` and check `command -v jobber`.

When setup installs the command outside your shell’s search path, it shows the line and files it can update for future terminals. Choose **Yes** to append that line or press Enter to leave the files alone. Open a new terminal and check `command -v jobber` again. Jobber leaves another command of the same name in place.

- [Bash](https://man7.org/linux/man-pages/man1/bash.1.html#INVOCATION) reads `~/.bashrc` for interactive non-login sessions. Login sessions use the first available file among `~/.bash_profile`, `~/.bash_login` and `~/.profile`. Setup offers both paths and uses `~/.profile` when no login file exists.
- [Zsh](https://zsh.sourceforge.io/Doc/Release/Files.html) reads `.zshrc` for interactive sessions, including login sessions. Setup uses the exported `ZDOTDIR` or your home directory.
- For other shells, linked startup files or a shell you launch separately, add the directory to your own shell configuration. The full command works independently of this change.

**If the name belongs to another tool**, keep using setup’s full command. If you skipped the offer or the command file was occupied, the full command starts with the path to `scripts/jobber` in your checkout. You can also run `bash setup.sh` there to confirm both [saved locations](storage.md#installation). Reconnect any missing drive first.

## Start or resume a conversation

Terminal chat is built in. A successful first interactive launch in setup opens an empty conversation if you skipped all optional connections. On later launches or with extra connections, run `jobber` after startup to open one. Keep input and output connected to the terminal. Jobber shows the return command when you open a chat and again after `/exit`. Keep it private. If you end the chat with `/new`, the original command no longer works. Opening the conversation requires no model call. Sending a prompt can incur charges.

Replace `ID` with the exact ID from the same Jobber home.

| Task | From any folder | From the checkout |
| --- | --- | --- |
| Resume a retained conversation | `jobber --session ID` | `npm run connect -- --session ID` |
| Show its model usage in another terminal | `jobber usage --session ID` | `npm run usage -- --session ID` |
| Inspect the model for future turns | `jobber models show` | `npm run models -- show` |
| Change the shared selection | `jobber models pick` | `npm run models -- pick` |

Use `/exit` to disconnect while leaving Jobber running. You can also resume with `jobber --resume ID`.

An idle chat can show [`dynamic model`](https://eve.dev/docs/agent-config#choose-the-model-dynamically). Jobber [reads the shared choice](../agent/lib/models.ts) when a turn begins and keeps it for that turn. Run `jobber models show` in another terminal and look for `effective.main` to check the [current selection](model-controls.md).

Use `/new` only to end the current session and begin another. The new conversation becomes a destination after your first message. Use `/clear` to remove the current model history in place.

An unavailable, ended or incompatible session cannot be resumed. After an [upgrade](storage.md#upgrading-eve), a readable history can belong to an unavailable release. Check the ID and `JOBBER_HOME`. If Eve reports a connection or session error after the terminal opens, exit and reconnect with the ID before typing. Eve can reset its prompt after an error. Run `jobber` without an ID when you want a fresh conversation.

For one reply, run `jobber --print "prompt"` from any folder. The checkout equivalent is `npm run connect -- --print "prompt"`. Jobber uses a separate conversation, prints the answer and exits. It does not enroll a terminal for updates. Shell history and process listings can contain the prompt.

## Read the usage report

**Last input** shows the token count for the last recorded main model input, with the configured context window when available. It does not measure remaining space. **Session usage** adds retained charges across turns and model changes, including recorded review usage once. The report excludes other sessions, scheduled work in separate sessions, Hindsight and agent-data.

The model ID comes from Eve when available. Jobber also records the selected connection and quick review model for new terminal turns. A deep review uses the linked specialist's observed model when available. Older records can lack route information. Eve can report zero for omitted token details, including quick review cache usage.

**Recorded USD** comes from Eve. **Estimated USD** uses current public text rates for eligible direct OpenAI or Anthropic main calls without a recorded price. When needed, the usage command requests the [models.dev catalog](https://github.com/anomalyco/models.dev#api) once without sending session details, prompts or credentials. Estimates separate ordinary input, cache reads, cache writes and output. Missing rates, custom endpoints, subscriptions and review costs without sufficient evidence stay unpriced. A partial amount covers only the identified records. Use provider statements for actual charges.

## Receive a background update

An interactive connection records that exact session for authenticated resume. With **Terminal updates** on, the session can also receive updates. Check `terminalUpdates` in `jobber status`. To change delivery for all sessions, run `jobber setup` and choose **Review or change settings** and then **Terminal updates**. If Jobber is running, [review the restart](storage.md#changing-a-running-installation) before saving. For [structured setup](storage.md#review-and-resume-setup), `--remove terminal` disables delivery and `--channel terminal` enables it. Both allow chat. A saved empty connection list keeps delivery off.

Setup alone creates no destination. [Session tests](../tests/terminal-lifecycle.mjs) cover authenticated resume with updates off and rejected delivery. [Installation tests](../tests/install-pty.py) check idle startup and resume from another shell. Use your [notification preferences](../scheduling/NOTIFICATION-POLICY.md) to explain when you want terminal updates. Disconnecting leaves the session eligible. A recent connection cannot establish that anyone is watching. To check for an update after disconnecting, resume the same ID while its history remains available.

Jobber saves the original before delivery. [Eve's literal reply](https://eve.dev/docs/channels/custom#channel-operations-and-session-handles) queues behind busy work without starting a model call. A confirmed result means the selected session recorded the exact text. Human visibility remains unknown. Unconfirmed attempts stay saved while Jobber checks the receipt. An ended session cannot receive a new update. Starting another conversation does not redirect saved messages.

## Implementation references

The [terminal client](../scripts/terminal.mjs) checks [both Node streams](https://nodejs.org/api/tty.html#tty) against [Eve 1.27’s interactive requirement](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/cli/dev/command.ts#L91-L93) before requesting or resuming a session. This prevents a redirected client from registering an unused destination. Usage and [one-shot printing](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/cli/dev/command.ts#L175-L223) work without an interactive terminal.

The [Eve 1.27.0 launcher](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/bin/eve.js) receives the local Basic header in memory. Jobber [creates an idle session](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/client/sessions.ts#L25-L49), verifies [HTTP membership and stream status](https://eve.dev/docs/channels/eve) and passes the ID to the [native client](https://eve.dev/docs/reference/cli#eve-remote-connect). Resume checks the saved owner and live stream because archived reads alone can still succeed for [stranded sessions](https://eve.dev/docs/concepts/execution-model-and-durability#stranded-sessions). The terminal follows retained history independently of that preflight.

[Session events](https://eve.dev/docs/guides/client/streaming) supply the total and stable fact positions. Each [bounded read](../models/context.mjs) asks for the current history once without reconnection. It advances the session cursor for the live admission check. Admission and usage start at zero. Recovery starts at the saved delivery boundary and respects cancellation. [Custom data](https://eve.dev/docs/guides/hooks#emit-custom-data-events) preserves turn selections. The [usage projection](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/protocol/session-projection/public-view.ts#L355-L476) already includes delegated charges. One bounded read of the selected parent plus linked review reads for attribution avoids scanning other conversations. The calculation follows the [AI SDK input categories](https://ai-sdk.dev/docs/reference/ai-sdk-core/stream-text) and [OpenCode's per-request pricing pattern](https://github.com/anomalyco/opencode/blob/cf1bd3bb3cdbd9107223c1d5ae93ed45d013fa4c/packages/ai/src/cost.ts#L12-L76).

The [existing outbox](../notifications/README.md) owns retry and recovery. PostgreSQL [upserts](https://www.postgresql.org/docs/18/sql-insert.html#SQL-ON-CONFLICT) preserve the first observation and [row locks](https://www.postgresql.org/docs/18/explicit-locking.html#LOCKING-ROWS) guard the active attempt. An [ambiguous submission](https://eve.dev/docs/patterns/durable-cross-channel-notifications#handle-ambiguous-delivery) can outlive Eve's deduplication window. A saved delivery ID and a matching completed turn allow reconciliation. An absent receipt leaves the attempt uncertain.

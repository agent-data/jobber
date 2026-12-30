# Jobber

Jobber is a personal job search assistant that runs on your computer. It looks beyond job titles, compares responsibilities with your experience and preferences, and can send recommendations to a chat you choose. Tell it why you passed on a role to refine the next search.

## Get started

**Returning?** Run [`jobber setup` or the full command you saved](docs/terminal.md#return-from-any-folder) to finish setup or change connections.

For a new installation, use a private terminal on a computer you can keep awake. You’ll need a regular account, Bash, Git, curl, internet access, [model access](docs/model-controls.md) and an [agent-data search key](https://agent-data.motie.dev/settings/account#api-key). Check [disk and system requirements](docs/storage.md#installation-size). Intel Macs need an existing Hindsight memory service.

Run this in Bash or Zsh on macOS or Linux. On Windows, [set up WSL2](docs/storage.md#installation) and use the Linux terminal. Keep the distribution running for background work. Startup and restart have been checked on Apple silicon macOS 15.5. Native Linux and WSL2 remain unverified.

This runs [install.sh](install.sh) from the GitHub preview branch. It opens **Install Jobber** using [setup.sh](setup.sh). The app download waits for your approval and uses the same commit as setup.

```sh
curl -fsSL https://raw.githubusercontent.com/agent-data/jobber/codex/apt584-preview/install.sh | bash
```

**From a checkout** — To inspect the preview before running it, clone the branch. If you already have it, open that folder and skip the clone.

```sh
git clone --branch codex/apt584-preview https://github.com/agent-data/jobber.git && cd jobber
```

Review the files, then run the same wizard in place.

```sh
bash setup.sh
```

**Getting help from an assistant?** Paste this request. This works without [a project skill](docs/mcp.md#guidance-ownership) or access to your accounts.

> Read the README at https://github.com/agent-data/jobber/tree/codex/apt584-preview and give me one command to install or resume Jobber on the computer I’ll keep running. Ask about my operating system and existing copy if needed. I’ll run it and enter secrets in my own terminal.

### Finish setup

Check **Application**, **Personal data** and **Command**. You can change the download folder or skip adding the command. Type **1** and press Enter to install. Enter alone keeps the choices open. **Cancel** leaves your files unchanged.

Setup asks separately before [installing missing tools or replacing packages](docs/storage.md#private-tools) and before [editing shell files](docs/terminal.md#return-from-any-folder). When **Jobber packages and Eve patch verified** appears, setup summarizes any [npm notices](docs/storage.md#private-tools) and opens the wizard. Keep the command beside **Resume setup**. If it starts with a full path, use that path in place of `jobber` below. If a check fails, follow the repair advice and run the printed retry command.

**Protect your checkout and [private home](docs/storage.md#paths-and-access).** Jobber saves keys in plaintext by default. People and assistants you [connect](docs/channels.md#choose-connections) share memory and schedules and can run commands and access files under your account. Only connect those you trust.

Use **↑/↓** to move, **Space** to select and **Enter** to confirm on lists with selection marks. For an action menu, follow the hint under the list.

1. **Chat model.** Choose a [provider](docs/model-controls.md). Sign in to ChatGPT for Jobber or enter your provider key. Search the model list by name, move into the results with an arrow key and select a model. You can also choose **Enter a model ID**. A model listing alone cannot confirm access.
2. **Memory.** [Hindsight](docs/managed-memory.md) remembers preferences and past searches. Install it locally or use an existing service. Local installation saves your choices before downloading. Check the memory model shown. Hindsight needs its own permission if it uses your ChatGPT plan.
3. **agent-data.** Enter your [search key](https://agent-data.motie.dev/settings/account#api-key) to find current openings. Setup checks a new key on the public service without running a search.
4. **Startup preferences.** A new heartbeat checks for useful work every four hours. If offered [startup at login](docs/storage.md#starting-at-login), press Enter for Yes or type **n** for manual startup. Either lets you start now.
5. **Optional connections.** Press Enter with nothing checked for terminal chat alone. Or select your [messaging apps and assistants](#conversation-channels) by name. Setup shows the order. Finish each connection or choose to finish it later. For an assistant, check the profile and decide whether to add the optional Jobber skill.

Approve the action that starts Jobber when prompted. Keep the terminal open and follow **Next** through startup. To pause, choose **Save and finish later** and [resume](docs/storage.md#review-and-resume-setup) with `jobber setup`. Cancelling discards unsaved edits. Earlier saves and sign-ins remain.

**Startup can resume scheduled work and deliveries.** Providers can charge for [quiet checks](docs/heartbeat-costs.md). Models receive prompts and tool context. Hindsight can send conversation details and job evidence to its provider. Searches send criteria to agent-data. Phone services handle contacts and messages.

### Start a conversation

- **Terminal only.** On the first interactive start, type in the empty chat that opens. If Jobber is already running, use `jobber` to open a new chat.
- **Phone.** Use the private chat you paired in Telegram or the direct chat you chose for your Linq line.
- **Assistant.** Once setup reports that it added Jobber, open a new session in that app. If setup gave you a manual step, finish it there first. [Check the connection](docs/mcp.md#connect-a-trusted-assistant) if the tools are missing.

Send this message yourself in the app you chose.

> I'd like to start looking for jobs with Jobber. Help me get started.

Continue in that conversation. Tell Jobber what you’d like to do next, or ask why a posting fits. [Check updates separately](docs/channels.md#check-each-connection).

**Keep the printed terminal resume command private.** Use `/exit` to leave Jobber running. Run the resume command in a new terminal to return to that conversation.

## Conversation channels

| Connection | Where to talk and receive updates |
| --- | --- |
| [Terminal](docs/terminal.md) | Resume with `jobber --session ID` to see updates for that session. Use `/new` only when you want to end it. |
| [Linq](docs/linq.md) | Choose your direct chat for each line. If needed, text the line while Jobber listens. Linq selects iMessage, RCS or SMS as available. |
| [Telegram](docs/telegram.md) | Choose a dedicated polling bot or your existing webhook. Pair your private chat and confirm the account and topic locally. Group access remains separate. |
| [Trusted assistants](docs/mcp.md) | Choose OpenClaw, Hermes, Claude Code, Codex, OpenCode, Other MCP app or A2A app. Receiving updates also needs an [authorized receiver](skills/jobber-setup/references/notifications.md). |

## Background updates

A new [heartbeat](skills/jobber-setup/references/daily-wake-up.md) checks every four hours by default. A check can finish quietly.

To edit your instructions, run `jobber setup`. If asked to check live services, choose **No** for local review. Choose **Review or change settings**, then **Heartbeat and notification preferences**.

Say “send it here” to use an established chat for a task. Otherwise Jobber can choose a destination using context, urgency and [your preferences](skills/jobber-setup/references/daily-wake-up.md#notification-guidance). If a specified destination disappears, the update stays saved and unsent. [Investigate a missing update](skills/jobber-setup/references/troubleshooting.md#investigate-a-missing-update) before asking for another send.

Run `jobber status` to check services and the live schedule while Jobber is running. Ask Jobber to pause the heartbeat to prevent future checks. Closing a chat leaves Jobber running, but sleep or shutdown can delay updates. Use `jobber stop` to stop managed services and `jobber start` to restart the same build.

## Uninstall Jobber

Run `jobber uninstall` and check the paths before confirming. Press Enter at the final question to cancel. Add `--dry-run` to [preview either choice](docs/storage.md#uninstall-preview) while Jobber keeps running.

- **Keep my data** is the default. To [return to your search](docs/storage.md#removing-jobber), repeat the install command and choose **Install Jobber with saved data**. Starting Jobber again requires a separate approval.
- **Remove Jobber and its data** deletes the reviewed local files permanently. Use `jobber uninstall --full` to go directly to this review. Check [what stays and how to finish interrupted removal](docs/uninstall.md).

## Documentation and help

[Setup recovery](docs/storage.md#review-and-resume-setup) · [Troubleshooting](skills/jobber-setup/references/troubleshooting.md) · [Support and GitHub Issues](.github/SUPPORT.md) · [Security policy](.github/SECURITY.md) · [Contributing](CONTRIBUTING.md)

Jobber builds on [eve](https://eve.dev/) from Vercel. See the [MIT license](LICENSE) and [third-party notices](NOTICE).

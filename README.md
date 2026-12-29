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

Setup asks separately before [installing missing tools or replacing packages](docs/storage.md#private-tools) and before [editing shell files](docs/terminal.md#return-from-any-folder). Keep the full command it prints if `jobber` is unavailable. Use it in place of `jobber` below. If setup verifies the base packages and Eve patch, an [npm install-script notice](https://docs.npmjs.com/cli/v11/commands/npm-ci/#strict-allow-scripts) for `@mongodb-js/zstd` needs no action.

**Protect your checkout and [private home](docs/storage.md#paths-and-access).** Jobber saves keys in plaintext by default. People and assistants you [connect](docs/channels.md#choose-connections) share memory and schedules and can run commands and access files under your account. Only connect those you trust.

1. Choose an [AI provider](docs/model-controls.md) and search for a model by name or enter its exact ID. Use an eligible ChatGPT plan, Vercel AI Gateway or an OpenAI, Anthropic, Google Gemini or OpenRouter key. API billing is separate from ChatGPT.
2. Terminal chat is built in. Press Enter to skip extra [channels](#conversation-channels) or use Space to select them. **None** means no extra channels. Enter your agent-data key privately. Setup checks access without running a search.
3. Choose [local memory](docs/managed-memory.md) or an existing Hindsight service. Hindsight needs separate permission to use ChatGPT. If offered [startup at login](docs/storage.md#starting-at-login), press Enter for Yes or type **n** for manual startup. Either choice lets you run Jobber now.
4. Check the schedule and choose the action that starts Jobber. If you see **Save and install**, check the memory model after installation, then choose whether to start. To pause setup, choose **Save and finish later**. [Resume](docs/storage.md#review-and-resume-setup) with `jobber setup`.

**Startup can resume scheduled work and deliveries.** Providers can charge for [quiet checks](docs/heartbeat-costs.md). Models receive prompts and tool context. Hindsight receives conversation details and job evidence. Searches send criteria to agent-data. Phone services handle contacts and messages.

### Start a conversation

If you start Jobber during fresh interactive setup with no extra channels, type your first request in the empty chat that opens. If you saved and returned later, run `jobber` after startup to open a chat. For extra channels, follow the pairing or registration steps below.

> Find technical leadership roles where I’d still design software. Compare jobs with and without direct reports.

Ask about one posting it finds. To check delivery separately, ask Jobber to schedule one update in that chat. Verify that you see it once there and nowhere else.

**Keep the printed resume command private.** Use `/exit` to leave Jobber running. Run the resume command in a new terminal to return to that conversation. Running `jobber` alone opens a new chat.

## Conversation channels

| Connection | Where to talk and receive updates |
| --- | --- |
| [Terminal](docs/terminal.md) | Resume with `jobber --session ID` to see updates for that session. Use `/new` only when you want to end it. |
| [Linq](docs/linq.md) | Choose your direct chat for each line. If needed, text the line while Jobber listens. Linq selects iMessage, RCS or SMS as available. |
| [Telegram](docs/telegram.md) | Choose a dedicated polling bot or your existing webhook. Pair your private chat and confirm the account and topic locally. Group access remains separate. |
| [Trusted assistants](docs/mcp.md) | Register each MCP or A2A client privately. Receiving updates also needs an [authorized receiver](skills/jobber-setup/references/notifications.md). |

## Background updates

A new [heartbeat](skills/jobber-setup/references/daily-wake-up.md) checks every four hours by default. A check can finish quietly.

To edit your instructions, run `jobber setup`. If asked to check live services, choose **No** for local review. Choose **Review or change settings**, then **Heartbeat and notification preferences**.

Say “send it here” to use an established chat for a task. Otherwise Jobber can choose a destination using context, urgency and [your preferences](skills/jobber-setup/references/daily-wake-up.md#notification-guidance). If a specified destination disappears, the update stays saved and unsent. [Investigate a missing update](skills/jobber-setup/references/troubleshooting.md#investigate-a-missing-update) before asking for another send.

Run `jobber status` to check services and the live schedule while Jobber is running. Ask Jobber to pause the heartbeat to prevent future checks. Closing a chat leaves Jobber running, but sleep or shutdown can delay updates. Use `jobber stop` to stop managed services and `jobber start` to restart the same build.

## Documentation and help

[Setup recovery](docs/storage.md#review-and-resume-setup) · [Troubleshooting](skills/jobber-setup/references/troubleshooting.md) · [Support and GitHub Issues](.github/SUPPORT.md) · [Security policy](.github/SECURITY.md) · [Contributing](CONTRIBUTING.md)

Jobber builds on [eve](https://eve.dev/) from Vercel. See the [MIT license](LICENSE) and [third-party notices](NOTICE).

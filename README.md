# Jobber

Jobber is a personal job search assistant that runs on your computer. It looks beyond job titles, compares responsibilities with your experience and preferences, and can send recommendations to a chat you choose. Tell it why you passed on a role to refine the next search.

## Get started

Use a private terminal on a computer you can keep awake. **Returning?** Use [`jobber setup` or the full command you saved](docs/terminal.md#return-from-any-folder).

For a new install, use a regular account with Bash, Git, curl and internet access. Check [platform requirements and disk space](docs/storage.md#installation-size). Intel Macs need an existing Hindsight memory service.

- **macOS and Linux** — Run the command below in Bash or Zsh.
- **Windows** — [Set up WSL2](docs/storage.md#installation) first, restart if needed and run the same command in your Linux terminal. Keep that distribution running for background work.

Startup and restart have been checked on Apple silicon macOS 15.5. Native Linux and WSL2 remain unverified.

This runs [install.sh](install.sh) from the GitHub preview branch. It fetches [setup.sh](setup.sh) and opens **Install Jobber**. The application download waits for your approval and uses the same commit as the installer. To inspect the files first, use a checkout.

```sh
curl -fsSL https://raw.githubusercontent.com/agent-data/jobber/codex/apt584-preview/install.sh | bash
```

**From a checkout** — If you already have this preview, open its folder and skip the clone. Otherwise, clone the preview and enter its folder.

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

Review **Application**, **Personal data** and **Command**. You can change the download folder or skip adding the command. Type **1** and press Enter to install the app and its packages. Enter alone keeps the choices open. **Cancel** leaves your files unchanged.

Setup asks separately before [installing missing tools or replacing packages](docs/storage.md#private-tools) and before [editing shell files](docs/terminal.md#return-from-any-folder). Keep the full command it prints if you won’t use `jobber`. If interrupted, [resume with the printed command](docs/storage.md#installation).

**Only connect people and assistants you trust.** They can ask Jobber to [run commands and access files under your account](docs/channels.md#choose-connections). Conversations share memory and schedules. Protect your checkout and [private home](docs/storage.md#paths-and-access), which stores keys in plaintext by default.

Model providers receive prompts and tool context. Hindsight receives conversation details and job evidence. Searches send criteria to agent-data. Phone services handle contacts and messages. These services can charge for use, including [quiet background checks](docs/heartbeat-costs.md).

1. Choose how to access your [AI model](docs/model-controls.md). Sign in to an eligible ChatGPT plan, use an OpenAI, Anthropic, Google Gemini or OpenRouter key, or select Vercel AI Gateway. Choose a model from your provider’s list or enter an exact ID. Gateway shows published prices and capabilities when available. API billing is separate from ChatGPT.
2. Terminal chat is built in. Press Enter to skip the optional [connections](#conversation-channels), or use Space to select them. Enter your [agent-data search key](https://agent-data.motie.dev/settings/account#api-key) privately. Setup checks account access without running a search.
3. Choose [local memory](docs/managed-memory.md) on compatible computers or connect an existing Hindsight service. Hindsight needs separate permission to use ChatGPT. The heartbeat runs **every four hours** by default. To edit your notification instructions, choose **Review or change settings** and then **Heartbeat and notification preferences**.
4. Choose **Save and finish later** to return with `jobber setup`, or select the action that starts Jobber. If setup offers **Save and install**, check the memory model after installation and choose whether to start. **Startup can resume scheduled work and deliveries that incur charges.** With no optional connections, a successful first launch in an interactive terminal opens an empty chat. Use `/exit` to leave Jobber running. Keep the printed resume command private.

## Conversation channels

| Connection | Where to talk and receive updates |
| --- | --- |
| [Terminal](docs/terminal.md) | Open a chat at the end of setup or run `jobber`. Keep the session ID private. Resume that chat with `jobber --session ID`. |
| [Linq](docs/linq.md) | Choose your direct chat for each line. If needed, text the line while Jobber listens. Linq selects iMessage, RCS or SMS as available. |
| [Telegram](docs/telegram.md) | Choose a dedicated polling bot or your existing webhook. Pair your private chat and confirm the account and topic locally. Group access remains separate. |
| [Trusted assistants](docs/mcp.md) | Register each MCP or A2A client privately. Receiving updates also needs an [authorized receiver](skills/jobber-setup/references/notifications.md). |

When you’re ready to use the model and search, try this request in your chosen chat.

> Find technical leadership roles where I’d still design software. Compare jobs with and without direct reports.

Ask about a posting it finds. Then check delivery separately by asking Jobber to schedule one update in that chat. Verify that you see it once there and nowhere else.

## Background updates

A new [heartbeat](skills/jobber-setup/references/daily-wake-up.md) checks every four hours by default. A check can finish quietly. Say “send it here” to use an established chat for a task. Otherwise Jobber can choose a destination using context, urgency and [your preferences](skills/jobber-setup/references/daily-wake-up.md#notification-guidance). If a specified destination disappears, the update stays saved and unsent. [Investigate a missing update](skills/jobber-setup/references/troubleshooting.md#investigate-a-missing-update) before asking for another send.

Run `jobber status` to check the saved schedule and services. Setup offers [startup at login](docs/storage.md#starting-at-login) where supported. Ask Jobber to pause the heartbeat to prevent future checks. Closing a chat leaves Jobber running, but sleep or shutdown can delay updates. Use `jobber stop` to stop managed services and `jobber start` to restart the same build.

## Documentation and help

[Setup recovery](docs/storage.md#review-and-resume-setup) · [Troubleshooting](skills/jobber-setup/references/troubleshooting.md) · [Support and GitHub Issues](.github/SUPPORT.md) · [Security policy](.github/SECURITY.md) · [Contributing](CONTRIBUTING.md)

Jobber builds on [eve](https://eve.dev/) from Vercel. See the [MIT license](LICENSE) and [third-party notices](NOTICE).

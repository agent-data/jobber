# Jobber

Jobber runs on your computer. It finds jobs across related titles, compares the work with your experience and preferences, and can send a recommendation to a chat you choose. Tell it why you passed on a role so it can refine the next search.

## Get started

Use a private terminal on a computer you can keep awake. You’ll need Bash, Git, curl, internet access and [room for the installation](docs/storage.md#installation-size). Use a regular account on macOS or Linux. **On Windows**, [set up WSL2](docs/storage.md#installation) first, restart if needed and run all Jobber commands in your Linux terminal. Startup and restart have been checked on Apple silicon macOS 15.5. Native Linux and WSL2 remain unverified.

**New installation.** This command runs [install.sh](install.sh) from the GitHub preview branch. It looks up the current commit and gets [setup.sh](setup.sh) and the new application from that commit. The branch can change. To inspect exactly what you’ll run, use a checkout below.

```sh
(set -o pipefail && curl -qfsS https://raw.githubusercontent.com/agent-data/jobber/codex/apt584-preview/install.sh | bash)
```

**From a checkout.** If you already have this preview, open its folder. Otherwise, clone the preview into a new folder and enter it.

```sh
git clone --branch codex/apt584-preview https://github.com/agent-data/jobber.git && cd jobber
```

Review the files, then run the same wizard in place.

```sh
bash setup.sh
```

**Getting help from an assistant?** Paste this request. No installed skill or account access is needed.

> Read the README at https://github.com/agent-data/jobber/tree/codex/apt584-preview and give me one command to install or resume Jobber on the computer I’ll keep running. Ask about my operating system and existing copy if needed. I’ll run it and enter secrets in my own terminal.

### Finish setup

Check the application folder and private home. Setup reuses compatible tools and asks before [installing missing software](docs/storage.md#private-tools). Accept the optional `jobber` command or keep the full command it prints. To [resume](docs/storage.md#review-and-resume-setup), use that command or run `bash setup.sh` in the same checkout.

1. Choose a [model](docs/model-controls.md) with an eligible ChatGPT plan, an OpenAI or Anthropic API key, or a Vercel AI Gateway key and credits. API billing is separate from ChatGPT. Get a separate search key from your [agent-data dashboard](https://agent-data.motie.dev/).
2. Keep **Terminal** checked for a first chat or select any [connections](#conversation-channels) you want. Choose local [Hindsight memory](docs/managed-memory.md) or an existing service. Local memory uses CPU retrieval by default and a separate model for generation. ChatGPT memory requires its own sign-in and permission.
3. Review your choices, time zone, notification preferences and costs. Save and approve the downloads you want. **Starting Jobber can resume scheduled work and pending deliveries.** Approve the build and startup when ready. Check the services, heartbeat and [each connection](docs/channels.md#check-each-connection). You can finish a connection later.

**Only connect people and assistants you trust.** They can ask Jobber to [run commands and access files under your account](docs/channels.md#choose-connections). Conversations share memory and schedules. Protect your checkout and [private home](docs/storage.md#paths-and-access), which stores keys in plaintext by default.

Model providers receive prompts and tool context. Hindsight receives conversation details and job evidence. Searches send criteria to agent-data. Phone services handle contacts and messages. These services can charge for use, including [quiet background checks](docs/heartbeat-costs.md).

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

Use the [command setup confirmed](docs/terminal.md#return-from-any-folder) from any folder. Run `jobber setup` to return or `jobber status` to check the saved schedule and services. Ask Jobber to pause the heartbeat to prevent future checks. Closing a chat leaves Jobber running, but sleep or shutdown can delay updates. Use `jobber stop` to stop managed services and `jobber start` to restart the same build.

## Documentation and help

[Setup recovery](docs/storage.md#review-and-resume-setup) · [Troubleshooting](skills/jobber-setup/references/troubleshooting.md) · [Support and GitHub Issues](.github/SUPPORT.md) · [Security policy](.github/SECURITY.md) · [Contributing](CONTRIBUTING.md)

Jobber builds on [eve](https://eve.dev/) from Vercel. See the [MIT license](LICENSE) and [third-party notices](NOTICE).

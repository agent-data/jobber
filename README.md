# Jobber

Jobber is a personal job-search assistant that runs on your computer. It finds roles across related titles, compares postings with your experience and preferences, and brings recommendations to your conversation.

[Get started](#get-started) · [Conversation channels](#conversation-channels) · [Background updates](#background-updates) · [Help](#documentation-and-help)

## Why Jobber exists

Job boards can filter by title and keywords. You still have to read the postings to learn how much time you’d spend designing software, managing people, or talking to customers. You may also be deciding which responsibilities you want.

Explore that decision with real postings. Try this in your first conversation.

> I want to keep designing software, but I am unsure whether I want direct reports.
> Compare technical leadership roles with and without formal people management.

Ask Jobber which job sites are available through [agent-data](https://agent-data.dev/). Narrow your search by location, pay, or working conditions. Ask for a quick review or a closer look at the responsibilities, conflicts with your requirements, and details the posting leaves unclear.

Tell Jobber what changed your mind. It can use saved postings and [Hindsight](https://hindsight.ai/) memory to reconsider earlier recommendations and refine future searches.

## Get started

This preview of Jobber 0.1.0 is for Apple silicon Macs with macOS 14 or later. Local startup and restart were checked on macOS 15.5. Other platforms remain unverified.

### Install the preview

Give a coding assistant the folder containing this README or a [permanent link to this version](https://docs.github.com/en/repositories/working-with-files/using-files/getting-permanent-links-to-files). You can use this request.

> Install this version of Jobber on my Mac. Help me choose where to talk to it and where to get updates. Explain who can reach my files and what can cost money before starting. I’ll enter private details myself.

For either method, use the source containing this guide, [Jobber setup](skills/jobber-setup/SKILL.md) and [Telegram setup](docs/telegram.md). If you’re reading this on GitHub, [download the source for the same revision](https://docs.github.com/en/repositories/working-with-files/using-files/downloading-source-code-archives) into a fresh folder. Keep it for future use. Setup does not migrate workspaces from the [earlier plugin](https://github.com/agent-data/jobber/tree/dba0c0992e9d7fc6533dd1be3003df7a311168f0).

Before setup, have these ready.

- [Git](https://git-scm.com/downloads), [Node.js 24 or 26 with npm](https://nodejs.org/en/download) and [uv](https://docs.astral.sh/uv/getting-started/installation/). Allow disk space for PostgreSQL and memory model downloads.
- A key for OpenAI, Anthropic or Vercel AI Gateway. Local memory uses a separate model with an OpenAI or Anthropic key. You can also connect an existing Hindsight service.
- A job search key from your [agent-data dashboard](https://agent-data.motie.dev/). Check [connection requirements](#conversation-channels) for any other accounts.

**Connect only people and assistants you trust.** They can ask Jobber to [use files and run commands under your Mac account](docs/channels.md#choose-connections). Conversations have separate histories and share personal memory, saved work and schedules. Jobber stores keys as plaintext under `~/.jobber` by default. Protect that folder and the checkout, including logs and traces.

Model and memory providers can process conversation details. Searches send criteria to agent-data. Phone services handle contacts and messages. Providers can charge for usage, including [quiet background checks](docs/heartbeat-costs.md).

### Choose a setup method

**With an assistant**, have it follow [the setup skill](skills/jobber-setup/SKILL.md) in this folder. Enter keys, phone details and pairing information only in your own terminal or messaging app. Keep them out of assistant chat and assistant-controlled terminals.

**By yourself**, open Terminal in the fresh Jobber folder and run the following commands. [Installation](https://docs.npmjs.com/cli/v11/commands/npm-ci/) replaces `node_modules` and applies Jobber’s patches. The second command opens the wizard.

```sh
npm ci --include=dev
npm run setup
```

Both methods walk you through the same choices.

1. Choose a provider and model. Search, refresh the list or enter an exact ID. The main model handles conversation, scheduled work and both review modes by default.
2. Choose all the connections you want. Terminal alone is enough. Review access, the time zone, memory service and downloads before you approve preparation.
3. Check the memory model and approve startup when ready. Setup can build and start Jobber for you. Run `npm run status` privately. Check the service, heartbeat and each connection separately.

If interrupted, resume in the same folder and home. Setup preserves completed steps. It sends no test prompt, search or message. Starting Jobber can resume scheduled work and pending deliveries.

## Conversation channels

| Connection | How to start | Where updates can go |
| --- | --- | --- |
| [Terminal](docs/terminal.md) | Run `npm run connect`. Save the session ID privately. | That interactive session. Return with `npm run connect -- --session ID`. |
| [iMessage or SMS](docs/linq.md) | Choose your assigned Linq line and direct chat. If no chat exists, text the line from your chosen phone while Jobber runs. | The selected direct chat on each line. Other eligible senders can still talk to Jobber. |
| [Telegram](docs/telegram.md) | Use a dedicated polling bot or your existing HTTPS webhook. After startup, pair your private chat and confirm it locally. | The paired chat and applicable topic. Pairing leaves native group access in place. |
| [Trusted assistants](docs/mcp.md) | Select MCP or A2A and register each client privately with the current address in status. | An [authorized receiver](skills/jobber-setup/references/notifications.md) for that conversation. A caller needs separate setup to receive updates. |

For another line, bot or client, use **Add a named account or assistant**. Check the next step for each selection. A conversation can work before its update destination is ready. When ready to use the model, ask Jobber which destinations it can use. Verify an actual update and follow-up separately in your chosen chat.

## Background updates

On a new installation with notification preferences in place, the [heartbeat](skills/jobber-setup/references/daily-wake-up.md) is due every four hours starting at the next local midnight, 4 a.m., 8 a.m., noon, 4 p.m. or 8 p.m. Check `dailyWakeUp` in `npm run status` for your saved timing and state. Keep the computer awake and Jobber running. A check can finish quietly.

Tell Jobber what deserves an update. Say “send it here” in an established conversation to keep that destination for a task. Otherwise Jobber can choose one destination using context, urgency and [your preferences](skills/jobber-setup/references/daily-wake-up.md#notification-guidance). If a specified destination disappears, the update stays saved and unsent. Learn how to [investigate a missing update](skills/jobber-setup/references/troubleshooting.md#investigate-a-missing-update).

Ask Jobber to pause the heartbeat to prevent future checks. Approve the change and check status again. Closing a conversation leaves background work running. Use `npm run stop` to stop Jobber and its managed services. Run `npm run start` to restart the same build.

## Documentation and help

- [Model settings](docs/model-controls.md) · [Memory](docs/managed-memory.md) · [Local storage](docs/storage.md) · [Heartbeat costs](docs/heartbeat-costs.md)
- [Troubleshooting](skills/jobber-setup/references/troubleshooting.md) · [Support and GitHub Issues](.github/SUPPORT.md) · [Security policy](.github/SECURITY.md) · [Contributing](CONTRIBUTING.md)

Jobber builds on [eve](https://eve.dev/) from Vercel. See the [MIT license](LICENSE) and [third-party notices](NOTICE).

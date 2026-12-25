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

Give your assistant this request.

> Help me set up Jobber from https://github.com/agent-data/jobber/tree/codex/apt584-preview on my computer. I want to find jobs and get updates in a chat I choose.

The [setup guide for assistants](skills/jobber-setup/SKILL.md) starts by checking for an existing installation. You choose separately whether to let the assistant talk to Jobber. [Dot](skills/jobber-setup/references/dot.md) can hand setup to a connected computer. Jobber has no built-in delivery to Dot. Choose another chat for direct updates.

### Install the preview

Choose a computer you can keep awake. Verify a conversation and a scheduled update on your computer before relying on them. Checks for this preview with Eve 1.27.0 covered two environments.

- **Apple silicon, macOS 15.5, Node 26.14.0.** Setup, server startup and restart with managed Hindsight passed. The terminal session and heartbeat schedule survived restart. These checks used no paid model or search and sent no messages.
- **Emulated Linux x64, Node 24.24.0.** Offline installation, setup recovery, wizard cancellation, build and type checking passed. In the same emulation, Node 26.14.0 stopped in npm before installation. Native Linux operation and Linux service startup remain unverified.

For Jobber 0.1.0, have these ready.

- [Git](https://git-scm.com/downloads), [Node.js 24 or later](https://nodejs.org/en/download) with npm (tested with npm 11) and [uv](https://docs.astral.sh/uv/getting-started/installation/) for the standard Python installation. Check [platform requirements and disk space](docs/storage.md#installation-size) before downloading.
- An [eligible ChatGPT plan](docs/model-controls.md#connect-an-eligible-chatgpt-plan), an OpenAI or Anthropic API key, or Vercel AI Gateway credits and a key. ChatGPT and API usage are billed separately.
- [Hindsight](docs/managed-memory.md) for memory and saved postings. Run it locally or connect an existing service. Local memory uses a separate model and can incur charges. Using ChatGPT for both Jobber and Hindsight requires separate sign-ins.
- A separate search key from your [agent-data dashboard](https://agent-data.motie.dev/) to finish preparation. See [conversation channels](#conversation-channels) for other accounts you may need.

**Connect only people and assistants you trust.** They can ask Jobber to [use files and run commands under your computer account](docs/channels.md#choose-connections). Conversations have separate histories and share personal memory, saved work and schedules. Jobber stores keys as plaintext under `~/.jobber` by default. Protect that folder and the checkout, including logs and traces.

Model providers receive prompts and tool context. Hindsight receives conversation details and job evidence. Searches send criteria to agent-data. Phone services handle contacts and messages. Providers can charge for usage, including [quiet background checks](docs/heartbeat-costs.md).

### Choose a setup method

**Returning or interrupted?** [Resume setup](docs/storage.md#review-and-resume-setup) in the same folder and private home. Keep your edits and installed software. Setup sends no test prompt, search or message. Setup does not migrate workspaces from the [earlier plugin](https://github.com/agent-data/jobber/tree/dba0c0992e9d7fc6533dd1be3003df7a311168f0).

**With an assistant**, use the request above. To use an exact version, substitute a [permanent link to its README](https://docs.github.com/en/repositories/working-with-files/using-files/getting-permanent-links-to-files) or give the assistant your existing folder. Sign in, enter keys and pair accounts yourself in a private terminal or provider app. Keep those details out of assistant chat and assistant-controlled terminals.

**By yourself**, [download the source for this revision](https://docs.github.com/en/repositories/working-with-files/using-files/downloading-source-code-archives) to a folder you’ll keep. Open a terminal in that new folder. [Installation](https://docs.npmjs.com/cli/v11/commands/npm-ci/#description) replaces the base `node_modules`, downloads missing packages and applies Jobber’s Eve patch. The second command opens the wizard.

```sh
npm ci --include=dev --no-audit
npm run setup
```

In the wizard, choose **Set up or change Jobber**. Both methods walk you through the same choices.

1. Choose a provider and model. Search, refresh the list or enter an exact ID. The main model handles conversation, scheduled work and both review modes by default.
2. Choose all the connections you want. Terminal alone is enough. Review access, the time zone, memory service and downloads before saving. Setup asks for download approval after saving your choices.
3. Check the memory model after preparation. If it uses ChatGPT, finish [Hindsight’s separate sign-in and plan authorization](docs/managed-memory.md#sign-in-to-chatgpt-for-memory). Approve building and starting Jobber when ready. Startup can resume scheduled work and pending deliveries.
4. Run `npm run status` privately. Check the services, [models](docs/model-controls.md#check-a-model-or-repair-a-blocked-choice), heartbeat and [each connection](docs/channels.md#check-each-connection). Try the [first request](#why-jobber-exists) in your chosen chat and ask about a posting it finds.

## Conversation channels

The base includes the Linq SDK for signed webhooks. Setup offers two [optional downloads](docs/channels.md#prepare-optional-software) when needed. The Linq CLI handles shared-line contact checks and local listening. The OpenCode delivery client lets Jobber check a session and post updates there. You can add either later. Calling Jobber from OpenCode over MCP needs neither.

| Connection | How to start | Where updates can go |
| --- | --- | --- |
| [Terminal](docs/terminal.md) | Run `npm run connect`. Save the session ID privately. | That interactive session. Return with `npm run connect -- --session ID`. |
| [iMessage or SMS](docs/linq.md) | Choose your assigned Linq line and direct chat. If no chat exists, text the line from your chosen phone while Jobber runs. | The selected direct chat on each line. Other eligible senders can still talk to Jobber. |
| [Telegram](docs/telegram.md) | Use a dedicated polling bot or your existing HTTPS webhook. After startup, pair your private chat and confirm it locally. | The paired chat and applicable topic. Pairing leaves native group access in place. |
| [Trusted assistants](docs/mcp.md) | Select MCP or A2A and register each client privately with the current address in status. | An [authorized receiver](skills/jobber-setup/references/notifications.md) for that conversation. A caller needs separate setup to receive updates. |

For another line, bot or client, use **Add a named account or assistant**. Check the next step for each selection. A conversation can work before its update destination is ready. When ready to use the model, ask Jobber which destinations it can use. Verify an actual update and follow-up separately in your chosen chat.

## Background updates

On a new installation with notification preferences in place, the [heartbeat](skills/jobber-setup/references/daily-wake-up.md) is due every four hours starting at the next local midnight, 4 a.m., 8 a.m., noon, 4 p.m. or 8 p.m. Check `dailyWakeUp` in `npm run status` for your saved timing and state. Keep Jobber running. Sleep or shutdown can delay checks and delivery. A check can finish quietly.

Tell Jobber what deserves an update. Say “send it here” in an established conversation to keep that destination for a task. Otherwise Jobber can choose one destination using context, urgency and [your preferences](skills/jobber-setup/references/daily-wake-up.md#notification-guidance). If a specified destination disappears, the update stays saved and unsent. Learn how to [investigate a missing update](skills/jobber-setup/references/troubleshooting.md#investigate-a-missing-update).

Ask Jobber to pause the heartbeat to prevent future checks. Approve the change and check status again. Closing a conversation leaves background work running. Use `npm run stop` to stop Jobber and its managed services. Run `npm run start` to restart the same build.

## Documentation and help

- [Model settings](docs/model-controls.md) · [Memory](docs/managed-memory.md) · [Local storage](docs/storage.md) · [Heartbeat costs](docs/heartbeat-costs.md)
- [Troubleshooting](skills/jobber-setup/references/troubleshooting.md) · [Support and GitHub Issues](.github/SUPPORT.md) · [Security policy](.github/SECURITY.md) · [Contributing](CONTRIBUTING.md)

Jobber builds on [eve](https://eve.dev/) from Vercel. See the [MIT license](LICENSE) and [third-party notices](NOTICE).

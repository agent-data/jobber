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

This branch contains a preview of Jobber 0.1.0 for Apple silicon Macs. The standard installation uses packages that require macOS 14 or later. Local startup and restart were checked on macOS 15.5. Other platforms remain unverified.

The default branch still contains the [job-search plugin](https://github.com/agent-data/jobber/tree/dba0c0992e9d7fc6533dd1be3003df7a311168f0). Start with a fresh checkout. Setup does not migrate plugin workspaces.

- Install [Git](https://git-scm.com/downloads), [Node.js 24 or 26 with npm](https://nodejs.org/en/download), and [uv](https://docs.astral.sh/uv/getting-started/installation/). Allow space for local PostgreSQL and memory model downloads.
- Get an API key for OpenAI, Anthropic, or Vercel AI Gateway. Managed memory needs an OpenAI or Anthropic key and uses a separate model. You can also connect an existing Hindsight service.
- Get a job search API key from your [agent-data dashboard](https://agent-data.motie.dev/). For iMessage, [prepare your Linq line](docs/linq.md#prepare-the-line) first.

Jobber’s tools run with your operating system permissions. Jobber stores credentials in plaintext under `~/.jobber` by default. Protect that directory and the checkout, including local logs and traces.

Model and memory providers can process conversation details. Job searches send criteria to agent-data. Linq handles phone numbers and messages for iMessage. These services can charge for use, even on [quiet background checks](docs/heartbeat-costs.md).

### Install the preview

To install with a coding agent, give it this instruction.

```text
Install Jobber from https://github.com/agent-data/jobber.git on branch codex/apt584-preview.
Read AGENTS.md and follow skills/jobber-setup/SKILL.md in that checkout.
I’ll enter credentials and verification details privately.
```

To install it yourself, run these commands in a new location. Keep the checkout for future conversations. The install replaces `node_modules` and applies Jobber’s patches.

```sh
git clone --branch codex/apt584-preview https://github.com/agent-data/jobber.git
cd jobber
npm ci --include=dev
```

### Choose a setup method

**Wizard.** Run this command in your own interactive terminal.

```sh
npm run setup
```

**Coding agent.** If you already cloned the preview, open that checkout in your agent and ask it to follow [the setup skill](skills/jobber-setup/SKILL.md).

Both methods use the same setup process. Enter keys, phone numbers, and verification details only in your own private terminal or Messages. Keep them out of chat and terminals controlled by the agent.

1. Choose a provider and model. Search, refresh the list, or enter an exact model ID. The main model handles conversation, scheduled work, and both review modes by default.
2. [Choose your connections](docs/channels.md#choose-connections) together. Terminal alone is enough. Check who can reach your files, the time zone, memory service and downloads before you approve preparation.
3. Check the separate memory model. Approve the build and startup when ready. Run `npm run status` and check both the service state and the conversation and delivery status of each connection.

If setup stops early, follow the reported next action. Repeat setup in the same checkout to keep completed steps. Setup sends no test prompt, job search, or message.

## Conversation channels

| Channel | How to start |
| --- | --- |
| [Terminal](docs/terminal.md) | Run `npm run connect`. Save the session ID. Use `npm run connect -- --session ID` to return to that conversation. |
| [iMessage](docs/linq.md) | Use an existing Linq account, API key, and iMessage line. After verification, check `listener.ready` is `true` and send a new direct message from your enrolled phone. |

Jobber registers each interactive terminal session for updates. It also runs the listener for your enrolled iMessage chat. A reply alone cannot prove a background update arrived. See [other integrations](skills/jobber-setup/references/notifications.md) for host-specific requirements. End-to-end delivery on those hosts remains unverified.

## Background updates

Jobber schedules a check every four hours at midnight, 4 a.m., 8 a.m., noon, 4 p.m., and 8 p.m. The first check is due at the next of those local times.

Keep the computer awake and Jobber running. A check can finish quietly.

Tell Jobber which roles to watch and what deserves a message. Specify a destination for a task or let Jobber choose using conversation context and [notification preferences](skills/jobber-setup/references/daily-wake-up.md#notification-guidance).

Ask Jobber to pause the heartbeat to prevent future checks. Approve the change and check the schedule with `npm run status`.

Closing a conversation leaves background work running. Use `npm run stop` to stop Jobber and its managed services. Run `npm run start` to restart the same build.

## Documentation and help

- [Model settings](docs/model-controls.md) · [Memory](docs/managed-memory.md) · [Local storage](docs/storage.md) · [Heartbeat costs](docs/heartbeat-costs.md)
- [Troubleshooting](skills/jobber-setup/references/troubleshooting.md) · [Support and GitHub Issues](.github/SUPPORT.md) · [Security policy](.github/SECURITY.md) · [Contributing](CONTRIBUTING.md)

Jobber builds on [eve](https://eve.dev/) from Vercel. See the [MIT license](LICENSE) and [third-party notices](NOTICE).

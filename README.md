<p align="center">
  <img src="docs/agent-data.svg" width="64" alt="agent-data">
</p>
<h1 align="center">Jobber</h1>
<p align="center"><strong>The open-source job search agent</strong></p>
<p align="center">Jobber searches across job boards, reads job descriptions and recommends opportunities based on your experience, interests and preferences.</p>
<p align="center">Use it directly or delegate your job search through Hermes, OpenClaw and other AI assistants.</p>
<p align="center">
  <a href="#installation">Install</a> ·
  <a href="#integrations">Integrations</a> ·
  <a href="#what-you-can-ask">Examples</a> ·
  <a href="#docs">Docs</a> ·
  <a href="https://github.com/agent-data/jobber/issues">Feature requests</a>
</p>

<a name="get-started"></a>

## Installation

**Preview** · macOS · Linux · Windows (WSL2) · [Requirements](#requirements)

```sh
curl -fsSL https://raw.githubusercontent.com/agent-data/jobber/codex/apt584-preview/install.sh | bash
```

<details>
<summary>Install from source</summary>

```sh
git clone --branch codex/apt584-preview https://github.com/agent-data/jobber.git && cd jobber
```

```sh
bash setup.sh
```

</details>

<a name="conversation-channels"></a>

## Integrations

Get new matches on your phone.

| Integration | What you can do |
| --- | --- |
| [**iMessage, RCS or SMS**](docs/linq.md) | Text Jobber at a number provided by Linq. |
| [**Telegram**](docs/telegram.md) | Chat with Jobber and receive new matches through your own Telegram bot. |
| [**AI assistants**](docs/mcp.md#connect-a-trusted-assistant) | Delegate searches to Jobber from Hermes, OpenClaw, Claude Code, Codex, OpenCode or another compatible MCP or A2A client. |

[Terminal chat](docs/terminal.md#start-or-resume-a-conversation) is built in. [Connect multiple apps](docs/channels.md#choose-connections) during setup or add them later.

## What you can ask

Jobber searches LinkedIn alongside regional sites like Germany's Kleinanzeigen and specialized job boards like 4dayweek.io.

[See all supported job boards →](docs/job-boards.md)

**Explore a career change**

> I'm a teacher in Chicago. My favorite part of teaching is designing lessons. Find me jobs outside the classroom where I could do more of that.

*Then follow up*

> I’d like to write training materials, but I don’t want to lead workshops. Which jobs would you still recommend? Flag any where it’s hard to tell.

**Look beyond the job title**

> Find remote engineering jobs where I'd still write code and mentor other engineers without having to manage a team.

**Delegate to your AI assistant**

> Use Jobber to find sales jobs in Boston with a base salary of at least $100,000 before commissions. Show me the most promising ones and explain why.

Jobber gets postings through [agent-data](https://agent-data.dev/), so your assistant can search across job boards without browsing each site or maintaining custom scrapers.

**Get notified about new opportunities**

> Every weekday morning, check for new nursing jobs in Seattle. Message me on Telegram if you find any with day shifts and no weekend requirements.

## Requirements

| | What you’ll need |
| --- | --- |
| **Model access** | An eligible **ChatGPT subscription** or an API key for a provider such as OpenAI, Anthropic, Google Gemini, OpenRouter or Vercel AI Gateway. You can also use local Ollama, an AWS profile for Bedrock or Google Cloud credentials for Vertex AI without a model API key. [Model options](docs/model-controls.md) |
| **Job search** | A separate [agent-data API key](https://agent-data.motie.dev/settings/account#api-key) to search job boards and read postings. [agent-data pricing](https://agent-data.dev/pricing/) |
| **Computer** | macOS, Linux or Windows (WSL2) with Bash, Git and curl. Plan for about 8 GB free with local memory on Apple silicon. Local memory retrieval runs on CPU by default. [System requirements](docs/storage.md#installation-size) |

Jobber requires [Hindsight](docs/managed-memory.md) to remember your preferences between searches. Setup installs it locally by default. You can also connect an existing Hindsight service, which Intel Macs require. One eligible ChatGPT plan can cover both Jobber and Hindsight, with separate sign-ins.

<a name="background-updates"></a>

Keep your computer awake and Jobber running for scheduled searches. By default, Jobber [checks for work](skills/jobber-setup/references/daily-wake-up.md) every four hours. These checks can use your plan or API credits even when Jobber sends no message. [Model cost estimates](docs/heartbeat-costs.md) · [Change or pause checks](skills/jobber-setup/references/daily-wake-up.md#change-it-through-conversation)

## Privacy and access

By default, Jobber [stores your search history and preferences on your computer](docs/storage.md#paths-and-access) and saves API keys in plain text.

Jobber sends search criteria to agent-data. Hosted model providers can receive conversation details and job descriptions. Messaging services handle your contact details and messages.

Only connect people and assistants you trust. They can ask Jobber to read files and run commands under your account.

## Docs

<a name="start-a-conversation"></a>

[Start a conversation](docs/terminal.md#start-or-resume-a-conversation) · [Check your connections](docs/channels.md#check-each-connection) · [Set up assistant updates](skills/jobber-setup/references/notifications.md)

<a name="uninstall-jobber"></a>

[Resume setup](docs/storage.md#review-and-resume-setup) · [Troubleshooting](skills/jobber-setup/references/troubleshooting.md) · [Uninstall Jobber](docs/storage.md#removing-jobber) · [Get help](.github/SUPPORT.md)

Built on Vercel’s [Eve](https://eve.dev/). [Contributing](CONTRIBUTING.md) · [Security policy](.github/SECURITY.md) · [MIT license](LICENSE) · [Third-party notices](NOTICE)

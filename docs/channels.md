# Native eve channels

## Choose connections

Open the [setup wizard](../README.md#get-started) or return with [`jobber setup`](terminal.md#return-from-any-folder). Choose all the connections you want. Use the [terminal](terminal.md) alone, add [a Linq line](linq.md), select [Telegram](telegram.md) or connect trusted assistants through [MCP or A2A](mcp.md#connect-a-trusted-assistant). Setup shows prerequisites before you apply. Check each pending connection before relying on it. Keep keys, phone details and addresses in your private terminal.

Jobber explicitly uses [Eve HostSandbox](https://eve.dev/docs/sandbox/host). Anyone who can ask Jobber to work can ask it to use files and run commands beyond its workspace under your account. Installation alone gives an assistant no ongoing access. A client with the shared owner password can inspect Jobber and use owner controls. Removing a registration leaves any copied password valid.

[Terminal chat](terminal.md#start-or-resume-a-conversation) is built in. Press Enter to skip all optional connections. Use the arrows to move and Space to toggle [check marks](https://bomb.sh/docs/clack/packages/prompts/#group-multiselect). To edit your selection, choose **Review or change settings** and then **Change connections**. **Terminal updates** has a separate control.

On repeat setup, the checklist shows only proposed additions. Press Enter to keep your saved accounts. For another connection of the same kind, choose **Add another account or assistant**. Press Space to select its app, then Enter to name it. Use short names without private details. To remove an account, select **Remove a saved connection or undo removal** in the settings menu. Check the name and affected updates before saving. Uncheck it there to undo. Use **Manage update destinations** for host receivers or to pause and restore [Linq updates](linq.md#choose-your-direct-chat) while keeping replies. Removing a client registration and [withdrawing a host's update destination](../skills/jobber-setup/references/notifications.md#1-establish-the-intended-destination) are separate decisions. A change to a running receiver or terminal permission can require a restart. [Assistant setup](mcp.md#setup-and-running-services) alone keeps Jobber running. Check `jobber status` for each connection's conversation, delivery and next action. A working conversation can still lack a receiver for updates.

## Prepare optional software

Setup includes the Linq CLI in the download review for local listeners. With a line selected, open **Change settings** and choose **Choose additional software for Linq** for contact checks. The CLI appears once even if you select several lines.

| What you want to do | What Jobber needs |
| --- | --- |
| Check [shared-line contacts](linq.md#prepare-the-line) or have Jobber receive messages with a local listener | Linq CLI |
| Use the terminal, Telegram, MCP (including [OpenCode updates](../skills/jobber-setup/references/opencode-notifications.md)), A2A or an [existing signed Linq webhook](linq.md#manual-listeners) alone | No additional Jobber software |

**Before connecting an account or to repair the CLI**, run `jobber setup --software-only` in your own terminal. Select the tasks, review what Jobber can reuse and approve any missing downloads. You can do this while Jobber runs. For [structured review](../skills/jobber-setup/references/local-setup.md#prepare-software-only), use `jobber setup --json --software-only --feature linq-contacts` or replace `linq-contacts` with `linq-listener`.

Follow the private next step for each task. Preparing software leaves services, settings, accounts and destinations alone. Disconnecting keeps the software for reuse. Reusing it grants no access. Builds, startup, status, scheduled work and delivery retries never install the CLI.

## Check each connection

Setup shows the order before asking for account details. For a saved token, participant lookup or pairing action, press Space to mark the choice, then Enter to confirm. When adding both phone services, finish [Linq](linq.md) first, then [Telegram](telegram.md). Complete each account or choose to finish it later. Setup can save a name without activating its receiver. **Setup pending** means you have not finished that step. **Set up later** records your explicit choice in the [private settings](storage.md#review-and-resume-setup). Deferral leaves a working receiver and its bindings in place. A live check confirms actual pairing separately. A second receiver may require another restart, which pauses conversations, managed memory and scheduled work. Verify the new account before approving the restart or choose **Finish later** to keep Jobber running.

Choose **Check live status again** to check a receiver. An existing pairing or direct chat needs no new link or message. The [Telegram start link](https://core.telegram.org/bots/features#deep-linking) appears only after you choose to pair a ready receiver. Cancelling ends setup and asks Jobber to retire that link. If cleanup fails, keep the link private and [wait five minutes before retrying](telegram.md). Earlier saves remain. The [terminal checks](../tests/wizard-pty.py) cover blocked inputs, deferral and return. A real pairing and delivery need separate checks in the intended chat.

Setup ends with the selected chat or the remaining connection step. If an assistant registration succeeded, use the invitation in that assistant. To return while Jobber runs, reopen setup and approve the live check. This can contact your external Hindsight service. Under **Finish a connection**, choose the account you want to revisit. For a pending phone, choose **Set up this account**. You can go back to the list or choose **Finish later and continue**.

- For [Telegram](telegram.md#set-up-a-local-bot), wait for the selected receiver and pair privately. For [Linq](linq.md#choose-your-direct-chat), check the line and direct chat separately. A paired or bound chat needs no repeat enrollment.
- For [MCP or A2A](mcp.md#connect-a-trusted-assistant), register each client privately at the current address. Setup can save a registration and optional skill for [OpenClaw or Hermes](mcp.md#prepare-private-access), [Claude Code](mcp.md#private-claude-registration), [Codex or OpenCode](mcp.md#codex-and-opencode). Check effective access in the intended client. A caller needs a separate receiver to get updates.
- A successful interactive first launch with no extra connections opens one [idle terminal conversation](terminal.md#start-or-resume-a-conversation). When you return to setup, choose additional channels or redirect output, use the printed command to open a conversation yourself. Keep your resume command private.

Conversation and delivery checks can use models and incur charges.

1. After starting, find every selected name under `connections` in `jobber status`. Compare `conversation`, `delivery` and `next` with the [connection guide](../README.md#conversation-channels). Stopped status shows your saved choices. Running status combines service checks with saved assistant choices. A named assistant in status does not establish registration in that app. Each [child process](https://nodejs.org/api/child_process.html#child_processspawncommand-args-options) inherits its own environment. The launch receipt records required and missing receiver credential names only. Both Eve and the worker need the input. An older receipt without this information reports `unknown`. Restart after changing credentials. A missing listener can leave other connections and the scheduler working.
2. For an approved conversation check, ask a short question in the intended chat and continue it there. A [phone conversation](phone-presentation.md) can show progress during longer work. Background posts can arrive after the answer.
3. Ask Jobber which [update destinations](../notifications/DESTINATIONS.md) it can use. The separate `destinations` list in setup describes configured host receivers. It can be empty even when an interactive terminal, selected Linq chat or paired Telegram chat is available. A group conversation does not become a private destination.
4. When you want to check delivery, choose one established destination. Look for the actual update there and check the other chats for duplicates. Ask a follow-up about the finding. If it fails, [trace the saved update](../skills/jobber-setup/references/troubleshooting.md#investigate-a-missing-update) before requesting another send.

For a local Linq line, check `software.filesVerified` on its entry in `connections`. This [file check](../optional/README.md#start-status-and-recovery) is independent of the running listener and receiver credentials. Follow `software.next` for a repair. Check outbound delivery separately if an incoming listener fails.

To change one connection, run `jobber setup` and choose **Review or change settings**. Select **Repair a saved connection or edit an account** or **Remove a saved connection or undo removal**. Check the retained choices and [review any restart](storage.md#changing-a-running-installation) before saving. [Assistant choices alone](mcp.md#setup-and-running-services) leave Jobber running. Removing a choice leaves the app’s own registration in place. Verify the remaining conversations and [the same saved schedule](../skills/jobber-setup/references/daily-wake-up.md#check-the-saved-schedule).

## Native extensions

The following reference covers optional extensions for developers. Use the installed [patched eve 1.27.0](../patches/README.md) from the checkout root. An extra adapter can change source, dependencies, account settings, and operating costs. Installing an adapter does not make it a proactive destination.

## Discover and configure a channel

Use the installed CLI to inspect the complete catalog and the chosen item. To connect a personal Telegram bot use [Jobber setup](telegram.md). The following registry commands are read-only.

```sh
npx --no-install eve registry list --json
npx --no-install eve registry search telegram --json
npx --no-install eve registry view channel/telegram --json
npx --no-install eve add --help
```

`registry search` defaults to ten results; use `registry list` for the full visible inventory. Inspect the item's dependencies, generated files, environment variables, setup command and linked provider instructions. The [native integration guide](https://eve.dev/docs/install-integrations) covers registry and setup behavior. The inventory below links each provider's configuration instructions.

When ready to configure the selected account, run `npx --no-install eve add` with that exact item name. Avoid adding a second receiver for a bot already connected through Jobber. Native add writes project files, can install dependencies, and can run account/resource setup. Use its normal interactive flow to choose the supported managed or portable path. For Web Chat, run `npx --no-install eve add channel/web` and choose Next.js or TanStack Start in the native framework prompt.

Installed Eve has **no add dry run**. `--skip-install` runs the item's setup flow; it is not a preview. `--skip-setup` skips setup but can still install dependencies. `--overwrite` replaces existing generated files. `--yes` accepts recommended setup choices, including choices in flows that provision resources. Noninteractive setup can exit 2 with a structured question or missing prerequisite and a continuation command; that is unfinished setup. Keep secrets in the documented environment/secret store, not command-line `--answer` values.

Complete provider authentication, sender authorization, webhook registration and host dependencies using the selected integration's instructions. Generated files and an exit code of zero do not establish readiness to receive a message. Rebuild with `npm run build`, explicitly restart the built service, and exercise that channel's real conversation path before calling it live-qualified. [Local lifecycle commands](terminal.md#return-from-any-folder) remain the normal start/connect/stop interface.

## Registry examples and prerequisites

This inventory reflects the December 4, 2026 registry. Check [the current catalog](https://eve.dev/r/registry.json) before selecting an item. The entries describe upstream prerequisites. They do not establish Jobber support.

### Native channel scaffolds

Each item name is an argument to `eve add`. The linked documentation owns the full credential, permission and network requirements.

| Item | Eve minimum | Provider setup and current boundary |
| --- | --- | --- |
| `channel/web` | 0.66.1 | [Web Chat](https://eve.dev/docs/install-integrations): native framework/deployment choices; creates a frontend under `apps/web`. Not included in the existing terminal setup. |
| `channel/web-tanstack` | 0.76.2 | [TanStack Start](https://eve.dev/docs/guides/frontend/tanstack): select through `channel/web`; hidden from ordinary registry listing. |
| `channel/slack` | 0.33.0 | [Slack](https://eve.dev/docs/channels/slack): Connect or portable app credentials, installation/scopes and reachable event/interactivity webhooks. Native transport is webhook based. |
| `channel/discord` | 0.33.0 | [Discord](https://eve.dev/docs/channels/discord): bot/application credentials and interactions endpoint. DMs, mentions and thread replies use the experimental native Gateway relay; self-managed operation adds one long-running relay per bot. |
| `channel/github` | 0.33.0 | [GitHub](https://eve.dev/docs/channels/github): Connect or app credentials, installation/permissions and reachable webhook. |
| `channel/linear` | 0.33.0 | [Linear](https://eve.dev/docs/channels/linear): Connect or app setup and reachable Agent Session webhook. Issue search/edit tools are a separate connection. |
| `channel/photon-imessage` | 0.33.0 | [Photon](https://eve.dev/docs/channels/photon): provider project/number, Connect or portable credentials and webhook. This uses the hosted provider, not the Mac Messages application. |
| `channel/linq` | 0.41.0 | Jobber already includes [Linq](linq.md). Choose a line and a direct chat. |
| `channel/teams` | 0.53.0 | [Microsoft Teams](https://eve.dev/docs/channels/teams): managed Connect or self-managed bot/app credentials, installation and reachable messaging endpoint. |
| `channel/telegram` | 1.0.0 | [Telegram](https://eve.dev/docs/channels/telegram): BotFather bot/token, Connect or portable setup and webhook secret. Portable setup also requires webhook registration. |
| `channel/twilio` | Not declared | [Twilio](https://eve.dev/docs/channels/twilio): account SID/token, number, messaging/voice webhook and native `allowFrom` configuration. Voice supplies transcripts and SMS replies, not full-duplex voice. |
| `channel/recall` | 1.0.0 | [Recall.ai](https://eve.dev/docs/channels/recall): experimental `@eve/recall`, provider API key, verification secret, meeting bot and public HTTPS webhook. |
| `channel/blooio` | Not declared | [Blooio](https://eve.dev/integrations/blooio): API key and webhook secret. **Listed but unavailable: `eve-channel-blooio@0.3.0` cannot receive/reply on Eve 1.x; upstream requires an updated package.** |

### Chat SDK bridge scaffolds

All 17 items below have no minimum Eve version declared. Their manifests install Chat SDK, the provider adapter and a state adapter. Provider setup includes its specified ingress verification and account permissions; credential names alone are not a complete activation recipe. Most scaffolds use in-memory Chat SDK state, whose thread subscriptions do not survive a process restart. Follow [native Chat SDK durable-state guidance](https://eve.dev/docs/channels/chat-sdk) when persistent subscriptions are required. Gmail's scaffold uses Redis.

| Item | Provider inputs and special prerequisites |
| --- | --- |
| `channel/chat-sdk-gchat` | [Google Chat](https://eve.dev/integrations/chat-sdk-gchat#configure): Google Chat credentials, endpoint URL and bot user ID. |
| `channel/chat-sdk-whatsapp` | [WhatsApp](https://eve.dev/integrations/chat-sdk-whatsapp#configure): Business Cloud access token, app secret, phone-number ID and verification token. |
| `channel/chat-sdk-x` | [X](https://eve.dev/integrations/chat-sdk-x#configure): consumer secret and user access token; follow the adapter's account/subscription setup. |
| `channel/chat-sdk-messenger` | [Messenger](https://eve.dev/integrations/chat-sdk-messenger#configure): Facebook app secret, Page access token and verification token. |
| `channel/chat-sdk-zernio` | [Zernio](https://eve.dev/integrations/chat-sdk-zernio#configure): API key, webhook secret and the intended connected platform account. |
| `channel/chat-sdk-velt` | [Velt](https://eve.dev/integrations/chat-sdk-velt#configure): API key and webhook secret for anchored comment delivery. |
| `channel/chat-sdk-sendblue` | [Sendblue](https://eve.dev/integrations/chat-sdk-sendblue#configure): API key/secret, sending number and webhook secret. |
| `channel/chat-sdk-novu` | [Novu](https://eve.dev/integrations/chat-sdk-novu#configure): secret key, agent identifier and configured downstream messaging integration. |
| `channel/chat-sdk-liveblocks` | [Liveblocks](https://eve.dev/integrations/chat-sdk-liveblocks#configure): project secret key and webhook secret. |
| `channel/chat-sdk-kapso` | [Kapso](https://eve.dev/integrations/chat-sdk-kapso#configure): API key, WhatsApp phone-number ID and webhook secret. |
| `channel/chat-sdk-dial` | [Dial](https://eve.dev/integrations/chat-sdk-dial#configure): API key, sending-number ID and webhook secret. |
| `channel/chat-sdk-agentphone` | [AgentPhone](https://eve.dev/integrations/chat-sdk-agentphone#configure): API key, agent ID and webhook secret. |
| `channel/chat-sdk-lark` | [Lark/Feishu](https://eve.dev/integrations/chat-sdk-lark#configure): app ID/secret and domain. **Listed but cannot receive: Eve's bridge does not support this adapter's WebSocket transport.** |
| `channel/chat-sdk-beeper` | [Beeper](https://eve.dev/integrations/chat-sdk-beeper#configure): Matrix base URL and access token. **Listed but cannot receive: Eve's bridge does not support Matrix sync/non-webhook ingress.** |
| `channel/chat-sdk-resend` | [Resend](https://eve.dev/integrations/chat-sdk-resend#configure): API key, webhook secret and sending address; configure inbound email delivery. |
| `channel/chat-sdk-gmail` | [Gmail](https://eve.dev/integrations/chat-sdk-gmail#configure): mailbox OAuth, Gmail API, handoff label, authenticated Pub/Sub push, durable Redis, and watch registration/renewal. Installing files does not start listening. Its immediate activation example is Vercel-specific; local first activation still needs qualification. |
| `channel/chat-sdk-inkbox` | [Inkbox](https://eve.dev/integrations/chat-sdk-inkbox#configure): API key, agent handle and signing secret. |

### Native surfaces outside the channel catalog

| Surface | Setup and evidence status |
| --- | --- |
| Eve HTTP / terminal / SDK | [Built-in Eve channel](https://eve.dev/docs/channels/eve), already authored in Jobber. Authenticated local readiness, terminal attach/disconnect/reconnect and restart were observed. Full normal conversation and scheduled-result qualification are tracked separately. |
| Vercel Board | `eve add extension/board`, minimum Eve 1.5.0. [Board](https://eve.dev/docs/channels/board) needs its native account/board setup. Hosted watches require a Vercel deployment; bundled local-development guidance uses manual wake. Automatic local watch delivery is not qualified. |
| Generic Chat SDK / custom channel | [Chat SDK bridge](https://eve.dev/docs/channels/chat-sdk) and [native `defineChannel`](https://eve.dev/docs/channels/custom) remain available authoring interfaces. No replacement adapter was added for the listed upstream failures. |
| MCP | Jobber authors Eve's full-agent MCP channel with its existing local authentication. Follow [MCP setup and qualification status](mcp.md). |
| A2A | One public local [Agent Card](mcp.md#connect-a-trusted-assistant) advertises A2A 1.0 over JSON-RPC and Basic authentication for all trusted callers. A2A push is unavailable. |
| ACP | Native [ACP](https://eve.dev/docs/protocols/acp) remains available. |

## Credentials and saved data

Keep secrets outside source control. Use the [credential prompt](../skills/jobber-setup/references/local-setup.md#configure-credentials) for Jobber inputs. For separate adapters, use the provider’s private credential mechanism.

The launcher adds its local address, `127.0.0.1`, to [Node’s proxy exemptions](https://nodejs.org/api/http.html#built-in-proxy-support) for supervisor requests and child processes. This keeps authenticated local calls direct even with an HTTP proxy. The launcher preserves existing exemptions with lowercase `no_proxy` taking precedence. [Eve 1.27’s client](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/client/client.ts#L40-L66) defaults to the process’s fetch unless the caller supplies one.

[Saved model and search credentials](storage.md#private-input) keep their matching server. For other settings, Jobber resolves supported overrides from the process environment, the home `.env`, `config.json`, and defaults, in that order. Saved [model choices](model-controls.md) belong to JSON. Eve can also load project environment files later. This cannot change the snapshot Jobber already resolved.

Eve 1.27 retains the [same ordered file loader](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/shared/development-env-files.ts#L7-L33) in its [build](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/cli/commands/build.ts#L40-L46) and [start](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/cli/run.ts#L246-L256) paths; this is source verification, not a repeat of every channel check. There is no credential copier or synchronizer. Directly launching `.output/server/index.mjs` bypasses Eve's loader and is not the documented Jobber launch path. Direct `eve add` also does not run Jobber's home-settings loader; follow native setup's credential locations and prompts.

The current application uses one configured fixed scope for personal memory and posting history. An external sender is not automatically the owner. Before activating a channel, configure its native authentication and sender authorization for the intended private audience; preserve the native verification controls. A channel can expose this same agent's tools and saved context to callers it admits. Local login-free access does not authorize anonymous external access. The managed service binds to loopback; reachable ingress is a separate explicit setup choice, not something channel installation enables automatically. See [Eve route protection](https://eve.dev/docs/guides/auth-and-route-protection).

## Preserve your project when updating

Native integrations become user-owned project code. Preserve channel/connection/schedule files, `apps/web`, native model choices, package dependencies, the resolved package-manager lockfile, `package.json` registry mappings and private environment/provider files. Preserve Jobber home, workspace, Hindsight data and native Workflow state as described in the [local guide](storage.md#paths-and-access). Keeping only `~/.jobber` is insufficient if your project lives elsewhere. Keep secrets out of Git; merge application updates with your nonsecret source changes instead of replacing the project with defaults.

An older session can remain readable without supporting continuation across versions. See [Workflow worlds](https://eve.dev/docs/guides/deployment/workflow-worlds). Verify a channel through its own conversation, update, and restart behavior before relying on it.

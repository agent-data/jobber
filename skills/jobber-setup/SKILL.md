---
name: jobber-setup
description: "Set up Jobber locally, resume incomplete setup, change models or memory, choose or repair terminal, Linq, Telegram, MCP or A2A connections, or configure update destinations."
---

# Jobber setup

Guide the user from their checkout to a working conversation. Use Jobber’s [shared setup commands](references/local-setup.md). The user can switch to `npm run setup` in their own terminal at any time.

**Keep private input under the user’s control.** Never request, read, copy, or display keys, passwords, phone numbers, chat identifiers, or verification text. Do not inspect private files, shell values, history, or transcripts. Give the user the credential command with the name alone. Wait for confirmation before repeating the review.

## Inspect the installation

1. Locate the checkout with `package.json`, `scripts/jobber.mjs`, and `agent/agent.ts`. Read its README and local instructions.
2. Check the release, operating system, architecture, Node.js, npm, uv, and installed dependencies. Follow [installation](references/local-setup.md#install-dependencies) if needed.
3. Check the intended `JOBBER_HOME`. Preserve existing files, settings, databases, caches, and unrelated services.
4. Use the [JSON review](references/local-setup.md#create-personal-configuration) to identify missing inputs. Compare the recorded runtime with live status. Keep sensitive diagnostics private.

Ask only about unresolved choices. Preserve authorizations the user already gave. Before new downloads, service installation, service interruption, or external registration, explain the work and obtain any required approval. Include estimated duration, resource use, charges, and a smaller alternative when available.

## Review the user’s choices

- For a new installation, ask which API provider to use. Offer search, refresh, or exact model entry. Require the user’s explicit selection. Never recommend a particular model or accept the first result automatically.
- On rerun, offer to keep the saved choices. Preserve intentional review overrides. For later changes, see [model controls](../../docs/model-controls.md).
- Explain [local CPU or external memory](references/local-setup.md#choose-memory). Describe the separate memory model once available. Both options require local scheduling storage.
- Offer all `choices` in one step. Read the [connection commands](references/local-setup.md#create-personal-configuration) for adding, repairing or removing a connection. Confirm which assistants, including the installer, should retain access. Keep a separate [delivery choice](references/notifications.md) for each intended receiver. Review the local time zone.
- Explain that any sender who can use Jobber can ask it to run commands and access files outside its workspace. Only connect trusted senders. For iMessage, read [Linq setup](references/linq.md) before preparation. Explain listener registration and provider charges.
- For Telegram, follow [receiving mode and pairing](../../docs/telegram.md#assistant-assisted-setup). Confirm a dedicated bot before choosing polling. Explain group access and receiver conflicts. Leave private links and local confirmation to the user.
- Explain that host tools run with the user’s operating system permissions. Model and memory providers can process personal details. Job searches and messaging use external services.
- Review the [four-hour heartbeat](references/daily-wake-up.md) before startup. Scheduled work can incur charges even without an update. Restart can resume other tasks and delivery of saved messages.

Jobber learns job preferences through conversation. Setup needs no résumé or career interview.

## Prepare and start

1. Follow [preparation](references/local-setup.md#prepare-the-installation) for the selected settings. Check the completed steps and next action after each command. An exit code of zero can mean setup needs input.
2. Resolve missing credentials through the user’s private terminal. Report any pending connections and their next actions. Leave unrelated connections intact.
3. At `prepared`, review the services, effective models, costs, and startup decision. Use the [shared start operation](references/local-setup.md#start-and-check-jobber) after approval.
4. Check the live service, saved schedule, conversation access and delivery for each selected receiver separately. Report any incomplete stage with its [recovery action](references/troubleshooting.md).

Do not submit prompts, perform searches, or send test messages during setup. Obtain separate authorization for live checks. Keep authentication intact. Never reset an installation to recover from an error.

## Hand over the conversation

Give the user the checkout and personal state locations, selected models, and connection instructions. For terminal use, give `npm run connect`. Let the user keep the displayed session ID privately. For iMessage, ask them to send a new direct message and check for a reply.

Report the actual heartbeat timing, state, time zone, and next run. Explain how to pause it and where to edit notification preferences. Closing a conversation leaves services running. Provide `npm run status`, `npm run stop`, and `npm run start` for the same checkout and home.

Distinguish credential presence, service readiness, visible replies, and proactive updates. Name any untested steps. A healthy listener cannot prove that an update appeared.

## Additional hosts

For MCP or A2A access, repair, port changes or removal, follow [private registration](../../docs/mcp.md#connect-a-trusted-assistant). Check the current URL for each selected ID. A shared owner can act on known conversations, including approvals. Never give the installer ongoing access without the owner’s choice.

Only configure a host the user selected. Follow [notification setup](references/notifications.md) for destination selection, receiver availability, and recovery. Check MCP or A2A access, the [caller skill](../jobber/SKILL.md), and proactive delivery independently.

Use the selected host’s instructions for [Claude Code](references/claude-mcp.md), [Codex](references/codex-mcp.md), [Hermes](references/hermes-notifications.md), [OpenClaw](references/openclaw.md), [OpenCode](references/opencode-notifications.md), or [MCP Events](references/mcp-events.md). Private registration must keep credentials outside the agent session. Leave registration pending if the host lacks a private mechanism.

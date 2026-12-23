---
name: jobber-setup
description: "Set up Jobber locally, resume incomplete setup, change models or memory, choose or repair terminal, Linq, Telegram, MCP or A2A connections, or configure update destinations."
---

# Jobber setup

Guide the user from their checkout to a working conversation. Use Jobber’s [shared setup commands](references/local-setup.md). The user can switch to `npm run setup` in their own terminal at any time.

**Keep private input under the user’s control.** Never request, read, copy, or display keys, passwords, phone numbers, or chat identifiers. Do not inspect private files, shell values, history, or transcripts. Give the user the credential command with the name alone. Wait for confirmation before repeating the review.

## Inspect the installation

1. Use the source folder or exact README revision the user supplied. Follow [Get started](../../README.md#get-started) if they need the source. Verify `scripts/jobber.mjs`, `agent/agent.ts` and `docs/telegram.md`. Read that copy’s README and local instructions.
2. Check the release, operating system, architecture, Node.js, npm, uv, and installed dependencies. Follow [installation](references/local-setup.md#install-dependencies) if needed.
3. Check the intended `JOBBER_HOME`. Preserve existing files, settings, databases, caches, and unrelated services.
4. Use the [JSON review](references/local-setup.md#create-personal-configuration) to identify missing inputs. Compare the recorded runtime with live status. Keep sensitive diagnostics private.

Ask only about unresolved choices. Preserve authorizations the user already gave. Before new downloads, service installation, service interruption, or external registration, explain the work and obtain any required approval. Include estimated duration, resource use, charges, and a smaller alternative when available.

## Review the user’s choices

- For a new installation, ask which API provider to use. Offer search, refresh, or exact model entry. Require the user’s explicit selection. Never recommend a particular model or accept the first result automatically.
- On rerun, offer to keep the saved choices. Preserve intentional review overrides. For later changes, see [model controls](../../docs/model-controls.md).
- Explain [local CPU or external memory](references/local-setup.md#choose-memory). Describe the separate memory model once available. Both options require local scheduling storage.
- Offer all `choices` in one step. Read the [connection commands](references/local-setup.md#create-personal-configuration) for adding, repairing or removing a connection. Confirm which assistants, including the installer, should retain access. Use [destination setup](references/notifications.md) for assistant receivers. Reuse the interactive terminal session, chosen Linq chat or paired Telegram chat for direct updates. Review the local time zone.
- Explain that any sender who can use Jobber can ask it to run commands and access files outside its workspace. Only connect trusted senders. For iMessage or SMS, read [Linq setup](references/linq.md) before preparation. Explain listener registration and provider charges.
- For Telegram, follow [receiving mode and pairing](../../docs/telegram.md#assistant-assisted-setup). Confirm a dedicated bot before choosing polling. Explain group access and receiver conflicts. Leave private links and local confirmation to the user.
- Check who can read each chat. Separate transcripts share personal memory, saved evidence and schedule controls. Model and memory providers can process personal details. Job searches and messaging use external services.
- Review [heartbeat settings](references/daily-wake-up.md) before startup. Four hours is the initial default. Scheduled work can incur charges even without an update. Restart can resume other tasks and delivery of saved messages.

Jobber learns job preferences through conversation. Setup needs no résumé or career interview.

## Prepare and start

1. Follow [preparation](references/local-setup.md#prepare-the-installation) for the selected settings. Check the completed steps and next action after each command. An exit code of zero can mean setup needs input.
2. Resolve missing credentials through the user’s private terminal. Report any pending connections and their next actions. Leave unrelated connections intact.
3. At `prepared`, review the services, effective models, costs, and startup decision. Use the [shared start operation](references/local-setup.md#start-and-check-jobber) after approval.
4. Check live service health and the saved heartbeat independently. Use [recovery](references/troubleshooting.md) for an incomplete service, connection or missed update.

Do not submit prompts, perform searches, or send test messages during setup. Obtain separate authorization for live checks. Keep authentication intact. Never reset an installation to recover from an error.

## Hand over the conversation

Give the checkout and personal state locations, effective models and actual heartbeat state, timing, time zone and next run when known. Explain [pause and notification preferences](references/daily-wake-up.md#notification-guidance). Closing a conversation leaves services running. Give `npm run status`, `npm run stop` and `npm run start` for that same checkout and home.

For **every selected connection**, summarize who can talk to Jobber, where updates can go, what was observed and the remaining owner action. Use nonprivate labels. Distinguish pending setup, a verified conversation and an update actually seen in the intended chat.

- Terminal users can run `npm run connect` and keep the session ID privately.
- For Linq, check each listener and chosen direct chat. First contact may require an ordinary text from the selected phone.
- For Telegram, check the receiving mode and have the owner pair privately after startup.
- For assistants, verify the current host registration and each selected receiver separately.

Finish when the user knows which connections they can use, which checks remain open and how to resolve each blocker.

## Additional hosts

For MCP or A2A access, repair, port changes or removal, follow [private registration](../../docs/mcp.md#connect-a-trusted-assistant). Check the current URL for each selected ID. A shared owner can act on known conversations, including approvals. Never give the installer ongoing access without the owner’s choice.

Only configure a host the user selected. Follow [notification setup](references/notifications.md) for destination selection, receiver availability, and recovery. Check MCP or A2A access, the [caller skill](../jobber/SKILL.md), and proactive delivery independently.

Use the selected host’s instructions for [Claude Code](references/claude-mcp.md), [Codex](references/codex-mcp.md), [Hermes](references/hermes-notifications.md), [OpenClaw](references/openclaw.md), [OpenCode](references/opencode-notifications.md), or [MCP Events](references/mcp-events.md). Private registration must keep credentials outside the agent session. Leave registration pending if the host lacks a private mechanism.

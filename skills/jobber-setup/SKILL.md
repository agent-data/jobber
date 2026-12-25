---
name: jobber-setup
description: "Install Jobber from a repository URL or folder on the owner’s computer, including with Dot. Resume setup, change models or memory, choose or repair terminal, Linq, Telegram, MCP or A2A connections, prepare software for shared-line contacts, Linq listening or OpenCode updates, or configure destinations."
---

# Jobber setup

Help one owner install Jobber, return to the same installation and reach a working conversation. Use Jobber’s [shared setup commands](references/local-setup.md). The user can switch to `npm run setup` in their own terminal at any time.

**Keep private input under the user’s control.** Leave sign-in links, codes, pairing, keys, passwords, phone numbers and chat identifiers with the user in their own terminal or provider app. Do not inspect private files, shell values, history, or transcripts. For [private inputs](references/local-setup.md#configure-credentials), follow `manualInputs` at their source. For supported prompts, give the user the credential command with the name alone. Wait for confirmation before repeating the review.

## Inspect the installation

Ask only about unresolved choices. Honor existing approvals. Before downloads, installation, service interruption or external registration, explain the work and obtain any missing approval. Include estimated duration, resource use, charges and a smaller alternative when available.

1. Identify the computer the owner wants to keep running. **For Dot**, follow the [connected computer handoff](references/dot.md) first. Verify where commands will run. If you lack local access, give the owner the same source and [terminal instructions](../../README.md#choose-a-setup-method) to use there. Keep Jobber on loopback.
2. Before creating anything, use the previous task or owner’s handoff to find the existing project folder. Check the intended `JOBBER_HOME` (default `~/.jobber`). Resolve missing or conflicting locations with the owner. Before first launch there may be no record of the project folder.
3. Keep the supplied folder and revision. For a URL, resolve it once to the [exact commit](https://docs.github.com/en/repositories/working-with-files/using-files/getting-permanent-links-to-files). Check its README, local instructions, `skills/jobber-setup/SKILL.md`, `scripts/jobber.mjs` and `agent/agent.ts`. If files are missing, the link opens the earlier plugin or the revision conflicts with the existing installation, confirm the intended version before proceeding. [Changing releases can interrupt conversations](../../docs/storage.md#upgrading-eve).
4. For a new installation, [get that revision](https://docs.github.com/en/repositories/working-with-files/using-files/downloading-source-code-archives) in a private folder the owner will keep. Preserve existing edits, settings, overrides, Workflow data, databases, caches and unrelated services. Check [prerequisites and dependencies](references/local-setup.md#install-dependencies).

**For a private check or software repair**, [prepare only the requested software](references/local-setup.md#prepare-software-only) for shared-line contacts, local Linq listening or updates in an OpenCode session. This works while Jobber runs. For a software-only request, hand off the private next step and stop here.

For ordinary setup, [review without saving](references/local-setup.md#create-personal-configuration). Verify the reported computer, checkout and home match the intended installation.

## Review the user’s choices

- Explain who receives prompts, tool context, job evidence, search criteria and messages. Compare [ChatGPT plan usage, direct API billing and Gateway credits](references/local-setup.md#create-personal-configuration). Preparation also requires a separate agent-data key. Offer search, refresh, or exact model entry. Require the user’s explicit selection. Never recommend a particular model or accept the first result automatically.
- On rerun, offer to keep the saved choices. Preserve intentional review overrides. For later changes, see [model controls](../../docs/model-controls.md).
- Explain required [local or external memory](references/local-setup.md#choose-memory). Describe the separate memory model once available. Both options require local scheduling storage.
- Offer all `choices` together, including connections that need a download. Read the [connection commands](references/local-setup.md#create-personal-configuration) for adding, repairing or removing a connection. Confirm which assistants, including the installer, should retain access. Use [destination setup](references/notifications.md) for assistant receivers. Reuse the interactive terminal session, chosen Linq chat or paired Telegram chat for direct updates. Review the local time zone.
- Explain that any sender who can use Jobber can ask it to run commands and access files outside its workspace. Only connect trusted senders. For iMessage or SMS, read [Linq setup](references/linq.md) before preparation. Explain listener registration and provider charges.
- For Telegram, follow [receiving mode and pairing](../../docs/telegram.md#assistant-assisted-setup). Confirm a dedicated bot before choosing polling. Explain group access and receiver conflicts. Leave private links and local confirmation to the user.
- Check who can read each chat. Conversations have separate histories and share personal memory, saved evidence and schedule controls.
- Review [heartbeat settings](references/daily-wake-up.md) before startup. Four hours is the initial default. Scheduled work can incur charges even without an update. Restart can resume other tasks and delivery of saved messages.

Jobber learns job preferences through conversation. Setup needs no résumé or career interview.

## Prepare and start

1. Follow [preparation](references/local-setup.md#prepare-the-installation) for the selected settings. Review the combined `downloads` before approval. Check `completed`, `status` and `next` after each command. An exit code of zero can mean setup needs input.
2. Resolve missing credentials through the user’s private terminal. Report any pending connections and their next actions. Leave unrelated connections intact.
3. After preparation, finish [memory authorization](references/local-setup.md#choose-memory) if required. Review the services, effective models, costs and startup decision. Use the [shared start operation](references/local-setup.md#start-and-check-jobber) after approval.
4. Check live service health and the saved heartbeat independently. Use [recovery](references/troubleshooting.md) for an incomplete service, connection or missed update.

Do not submit prompts, perform searches, or send test messages during setup. Obtain separate authorization for live checks. Keep authentication intact. Never reset an installation to recover from an error.

## Hand over the conversation

At any interruption or handoff, give the owner a private note to keep outside the checkout. Include the computer, source link and revision, checkout path, `JOBBER_HOME`, completed steps, outstanding owner action and exact resume command. Record unsaved nonsecret choices. Omit credentials, private IDs, logs and transcripts. A new assistant should verify those locations and repeat the review for the same scope before continuing.

After startup, give the effective models and actual heartbeat state, timing, time zone and next run when known. Explain [pause and notification preferences](references/daily-wake-up.md#notification-guidance). Closing a conversation leaves services running. Sleep can delay checks and delivery. Give `npm run status`, `npm run stop` and `npm run start` for that same checkout and home.

For **every selected connection**, summarize who can talk to Jobber, where updates can go, what was observed and the remaining owner action. Use nonprivate labels. Verify an answer and follow-up in the intended conversation before reporting a verified conversation. [Verify delivery separately](../../docs/channels.md#check-each-connection) by observing an update in the intended chat alone. Mark untested steps explicitly.

- Terminal users can run `npm run connect` and keep the session ID privately.
- For Linq, check each listener and chosen direct chat. First contact may require an ordinary text from the selected phone.
- For Telegram, check the receiving mode and have the owner pair privately after startup.
- For assistants, verify the current host registration and each selected receiver separately.

Finish when the user knows which connections they can use, which checks remain open and how to resolve each blocker.

## Additional hosts

For MCP or A2A access, repair, port changes or removal, follow [private registration](../../docs/mcp.md#connect-a-trusted-assistant). Check the current URL for each selected ID. A shared owner can act on known conversations, including approvals. Never give the installer ongoing access without the owner’s choice.

For Dot as a caller or destination, [check its limits](references/dot.md) first. Only configure a host the user selected. Follow [notification setup](references/notifications.md) for destination selection, receiver availability, and recovery. Check MCP or A2A access, the [caller skill](../jobber/SKILL.md), and proactive delivery independently.

Use the selected host’s instructions for [Claude Code](references/claude-mcp.md), [Codex](references/codex-mcp.md), [Hermes](references/hermes-notifications.md), [OpenClaw](references/openclaw.md), [OpenCode](references/opencode-notifications.md), or [MCP Events](references/mcp-events.md). Private registration must keep credentials outside the agent session. Leave registration pending if the host lacks a private mechanism.

---
name: jobber
description: "Work with Jobber on job searches and hiring-related assistance. Use for explicit Jobber requests, career preferences, opportunity research, interview preparation, continuing conversations, and received Jobber updates."
---

# Work with Jobber

Jobber helps the user get hired. It has its own instructions, tools, models, conversation, and memory. Delegate the user's task to Jobber. Treat “I'd like to start looking for jobs with Jobber. Help me get started.” as a request to begin a conversation with Jobber. This skill coordinates that conversation. Jobber chooses its search, review, and memory procedures.

For a received, replayed or missing Jobber update, first read [received updates and follow-up](references/received-updates.md). Then use the conversation steps below when the user needs Jobber.

For a connected A2A host, follow [A2A delegation, approvals and recovery](references/a2a.md). The steps below apply to MCP.

## 1. Discover the connected tools

Find the connected Jobber server through the host's tool discovery. Read its current descriptions and input schemas. Clients can add a prefix to tool names. This guide uses their logical names: `agent_start`, `agent_send`, `agent_get`, `agent_update`, and `agent_cancel`.

Use the discovered Jobber tools for delegation. The skill grants no access. If a required tool is missing after registration, have the user open a fresh session in the intended app and profile. If tools are still missing, use `jobber-setup` when available. Otherwise direct the user to run `jobber setup` or the printed setup command privately on the computer running Jobber. For a saved connection on a running installation, approve the live check and choose that app. Keep credentials, private commands and logs out of chat. Stop until the tools are available.

**Continue when:** You can identify the connected Jobber tools and their current arguments.

## 2. Prepare the request and relevant context

Put the user's request first. For an update follow-up, use the [received-update procedure](references/received-updates.md#3-continue-through-jobbers-conversation-tools) and keep earlier content in the receiving conversation. For other requests, pass context that can change Jobber's answer. Include relevant career information, preferences, corrections, and opportunity references already available in this conversation. Preserve important conditions and uncertainty.

For ongoing work, distinguish the requesting conversation from the destination for updates. Keep the user’s exact scope and preferences. If they say “send it here”, ask Jobber to verify the intended receiver. If this host has no matching receiver, explain the gap and offer setup or an established destination. A host that already schedules the work can call Jobber directly. Create a Jobber schedule only when requested.

For a résumé, extract the relevant text through your available file tools. Supply that text in the message. A filename or resource link alone does not transfer the file to Jobber. Its message interface accepts text. Follow the connected tool's input constraints. Explain a validation failure before choosing how to divide or revise the text.

Use an existing Jobber `invocationId` when this request continues that conversation. Keep references in your normal conversation context. Jobber memory can help a new conversation, but it does not reproduce a missing transcript.

**Continue when:** The request carries the available context and identifies whether this is a new or continuing conversation.

## 3. Start or continue the conversation

For a new conversation, call `agent_start` with `message`. For a continuing conversation, call `agent_send` with its exact `invocationId` and `message`.

A send uses `steer` by default. Use it for a correction or related input that should affect active work. Use `turnPolicy: "queue"` when the input should wait until the active turn finishes. Steering takes effect at a supported execution boundary. It does not undo a tool that already executed. Several deliveries can share one turn and answer, including queued inputs that Jobber processes together.

Retain the returned `invocationId` and `deliveryId` with the request. Use these exact values in later calls. Acceptance is the start of following the request, not evidence of a completed answer.

If the call fails or its response is lost, read [recovering a conversation](references/controls-and-recovery.md). That reference separates uncertain acceptance from a confirmed rejection.

**Continue when:** You hold the returned references, or you can explain why acceptance remains unknown.

## 4. Follow the selected delivery and answer questions

Call `agent_get` with both retained references. This selects the delivery and its associated turn. A read without `deliveryId` follows the latest conversation state instead.

Follow the selected work while its status is `working`. Wait at least the returned `pollAfterMs` before another read. A delivery can be unobserved immediately after acceptance. An unobserved selector does not prove that the delivery exists or that the reference is invalid. Use the exact returned reference. Report the observed state without substituting another turn's answer.

If `statusMessage` directs you to current conversation input, read `agent_get` without `deliveryId`. Resolve that input with the question and sign-in rules below. Then resume reads with the original `deliveryId` to establish its outcome.

For `input_required`, relay Jobber's questions and approval choices to the user. Preserve the pending interaction identifiers. Keep approval choices with the original requester. Wait for their explicit decision. Submit the user's complete answer batch through `agent_update`, using the current `responses` schema. Jobber rejects partial batches. Ordinary messages use `agent_send`. Pending answers use `agent_update` so Jobber can resolve the interaction.

For a `signIn` interaction, relay the supplied instructions privately. The user completes that action outside `agent_update`. Then read the original selected delivery again. A waiting result can change when its turn resumes.

**Continue when:** The selected work has an observed outcome, or Jobber needs an actual user response or recovery action.

## 5. Explain the result and continue from it

When the selected status is `completed`, present its actual result. A result can be absent. Explain that outcome without inventing an answer.

Preserve its material evidence, source links, qualifications, and unresolved questions. Explain a `failed` or `cancelled` outcome and its practical effect. Include `deliveryOutcome` and `deliveryReason` when they explain refused or ignored input. Keep a shared-turn answer associated with each delivery that joined that turn.

Distinguish a completed request from a running request or a request that needs input. Report only actions and outcomes that the returned evidence supports. Keep the conversation reference available for the user's next message.

For a stop request, transport loss, or an unavailable reference, read [controls and recovery](references/controls-and-recovery.md).

**Complete when:** The user receives the observed answer or blocker and understands the next useful action.

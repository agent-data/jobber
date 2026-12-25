# Set up Jobber with Dot

Jobber and its schedules stay on the owner’s computer. Dot can coordinate setup from the cloud.

1. Have the owner open Dot’s profile in ChatGPT on the intended computer. Under [Computers](https://learn.chatgpt.com/docs/dots/computers-and-apps#connect-your-computers), check that computer’s connection. To connect it, choose **Allow**, review the request and choose **Allow access**. Keep the computer online with ChatGPT open during setup.
2. [Continue the existing local Codex task](https://learn.chatgpt.com/docs/dots/tasks-and-memory#assigned-work) if available, or start a local ChatGPT or Codex task on that computer. Pass the owner’s goal, exact source link and [setup guide](../SKILL.md). Verify the task’s computer before running commands. Keep private inputs and raw results with the owner because [task context can reach the cloud](https://learn.chatgpt.com/docs/enterprise/cloud-local-access).
3. If the computer is unavailable, give the owner the same link and [local instructions](../../../README.md#choose-a-setup-method) to continue there, alone or with a local assistant. For interrupted work, include the [private handoff](../SKILL.md#hand-over-the-conversation). Keep Jobber on loopback and leave its heartbeat with Jobber. A second scheduled task in Dot would duplicate work.

**If the owner wants to talk to Jobber through Dot**, check for an authorized local client with [private registration](../../../docs/mcp.md#connect-a-trusted-assistant). A response in a local task only verifies that task. Verify an answer and follow-up in the requested chat before reporting it works.

**If the owner wants updates in Dot**, leave that request pending. Jobber supports [MCP Events over stdio](mcp-events.md) for compatible local clients. It has no built-in delivery to Dot, which requires [webhook subscriptions](https://developers.openai.com/plugins/build/mcp-events#before-you-start). Offer an [existing destination](notifications.md#1-establish-the-intended-destination) and wait for the owner’s choice.

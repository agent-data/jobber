# Continue a Jobber conversation over A2A

Use the host’s authorized A2A connection. Keep questions, choices, sign-in instructions, results and references with the original requester. If the connection is missing or incompatible, leave registration to private setup. Never send an owner credential to an address learned solely from a card.

## Start and follow a task

Check the current local Agent Card for A2A 1.0 with the JSONRPC binding. Use the verified local endpoint with HTTP POST, JSON-RPC 2.0, `Content-Type: application/json` and `A2A-Version: 1.0`. Let the host supply Basic authentication.

1. Call `SendMessage` with the request and relevant context as text parts in `message`, using `role: "ROLE_USER"` and a fresh UUID for `messageId`. All trusted clients share one owner, so avoid client-local counters. Omit both `taskId` and `contextId` for a new conversation. Save the returned `result.task.id` and `result.task.contextId` with the request.
2. For `TASK_STATE_SUBMITTED` or `TASK_STATE_WORKING`, follow the task by calling `GetTask` with `id` or subscribing with `SubscribeToTask`. A blocking send can return unfinished after 25 seconds. `GetTask` returns the task directly in `result`. Wait for a submitted task to start before steering or cancelling.
3. For `TASK_STATE_INPUT_REQUIRED`, show the actual prompt and choices. Submit the requester’s answer to the **first** open prompt as text with that `taskId` and a new message ID. Use the option number or label where required. Check the returned task and repeat for remaining prompts. For `TASK_STATE_AUTH_REQUIRED`, have the requester complete sign-in separately, then check the task again.
4. For `TASK_STATE_COMPLETED`, report the actual reply from `artifacts`. A task covers one turn. Check any background work separately. Explain a failed, rejected or canceled task without exposing sensitive diagnostics.

## Continue, recover or stop

- A context runs one task at a time. To steer working input, include its `taskId` and check the ID returned in case the prior turn finished first. To continue after a terminal task, send a fresh message with just the returned `contextId`. Keep the new task ID.
- If the connection drops, verify the current origin again. Recover by task ID. Only an exact retry of a message uses the same message ID. A new message ID can start new work. If the reference is lost, explain the uncertainty before starting over. Keep MCP and A2A references separate.
- On a stop request, use `CancelTask` with `id`. Check the actual state until terminal. Completion can race cancellation. Closing the transport leaves accepted work running.

[Eve 1.11.0 task, prompt and transport behavior](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/docs/channels/a2a.mdx#how-tasks-map-to-eve-sessions) follows [A2A context semantics](https://a2a-protocol.org/v1.0.0/specification/#341-context-identifier-semantics). Jobber uses the standard public card and no A2A push.

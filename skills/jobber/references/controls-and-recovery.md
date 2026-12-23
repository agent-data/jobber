# Controls and recovery

Read this reference when the user wants to stop active work, the connection fails, or a retained reference is unavailable.

## Stop the active turn

Call `agent_cancel` with the conversation's `invocationId` when the user asks to stop active work. Follow its actual result with `agent_get` for the selected delivery.

Cancellation is cooperative and can race with completion. It targets the active turn and preserves the conversation. A terminal latest state can return without sending cancellation. Queued inputs can still run afterward. This interface has no per-delivery cancellation or queue deletion. A cancellation acknowledgment alone does not establish that all outstanding work stopped.

Explain the observed boundary if the user wants all outstanding work to stop. Report any active or queued work that you can establish from returned evidence. This interface has no queue listing. Preserve the conversation for later messages.

## Reconnect with retained references

After a restart, verify the current local endpoint through setup before reconnecting. An automatically chosen port can change. Use the host's native MCP reconnect control after a transport failure. A transport connection and a Jobber conversation have different lifetimes. Disconnecting the client does not cancel accepted work.

After reconnecting, read the retained `invocationId` and `deliveryId` with `agent_get`. Continue the same available conversation with `agent_send`. Use the result to explain what happened during the disconnection.

## Resolve uncertain acceptance

A tool result with `isError` reports an operation error. It does not prove that start or send failed before admission. Distinguish explicit validation or rejection from uncertain acceptance. A returned `status: "failed"` reports failure of the selected work. Explain the returned error at that boundary.

If a start or send response is lost, the message might still be accepted. Report that uncertainty. Repeating a mutation can duplicate work. Use any returned references to inspect the existing request before choosing another submission.

If no reference returned, explain what remains unknown. Agree on a new conversation or submission explicitly when that is the useful next action. This interface provides no conversation search or recovery by message text.

## Explain unavailable references

For an unknown, ended, or inaccessible conversation, report the returned error and its practical effect. Check that you used the exact retained reference and the intended Jobber connection.

If the reference is unavailable, make a new conversation an explicit choice. Supply the context still available to you. Jobber can use its configured memory, but the new conversation does not recover the old transcript.

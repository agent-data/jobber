# Jobber and Dot

For installation, ask for the [terminal command](../../../README.md#get-started) and run it on the computer that will host Jobber. Keep sign-in, private inputs and logs there. [Local task context can reach the cloud](https://learn.chatgpt.com/docs/enterprise/cloud-local-access).

To talk to Jobber from an authorized local client, use [private registration](../../../docs/mcp.md#connect-a-trusted-assistant). An answer in a local task verifies only that task. Check an answer and follow-up in the intended chat.

Jobber has no built-in delivery to Dot. It offers [MCP Events over stdio](mcp-events.md) to compatible local clients. Dot requires [webhook subscriptions](https://developers.openai.com/plugins/build/mcp-events#before-you-start). Use an [established destination](notifications.md#1-establish-the-intended-destination) for updates and keep the schedule in Jobber.

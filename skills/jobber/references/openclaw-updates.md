# Receive an OpenClaw update

Use this reference when Jobber's update arrives through an OpenClaw messaging channel.
Follow the shared [received-update procedure](received-updates.md) for attribution, presentation and Jobber follow-up.

A named hook admits requested assistant work. Follow the receiving agent’s own instructions and result policy. Use the hook run ID for host completion logs and the original Jobber ID for evidence. Admission alone cannot establish model work or chat delivery.

A native `send` result reports channel delivery. It does not prove display or human reading.
OpenClaw owns any transcript mirror. A channel receipt does not prove the current agent context contains the update.
Use the message's notification identity, original time and saved finding references.
Follow the shared procedure to reuse a Jobber MCP invocation or start a new one with the minimum reference needed.
An OpenClaw `runId`, channel message ID or originating Eve session is not a Jobber MCP invocation.

A repeated original retains its identity and time. Treat it as the same update.
The native send cache does not provide restart-safe deduplication.
A lost response, partial send or native queue-custody error can leave delivery uncertain.
Preserve that uncertainty. Do not resend the whole message merely because the CLI failed.
For unresolved delivery, check the retained attempt and native channel using the [delivery evidence table](received-updates.md#delivery-evidence-and-recovery).

A literal send does not start another host model to relay finished text.
Normal follow-up can use the host's configured model and tools.
An explicit stop remains the user's instruction. Explain separately whether future Jobber work or channel delivery is paused.

**Complete when:** The user can identify the original and its delivery evidence, and follow-up has an answer or an explained blocker.

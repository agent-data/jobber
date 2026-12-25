# Connect iMessage or SMS through Linq

Use the [shared setup commands](local-setup.md) with the selected checkout and `JOBBER_HOME`. The [Linq guide](../../../docs/linq.md) covers prerequisites, registration and recovery.

## Choose each line and direct chat

1. Explain that every eligible sender, including group participants, can use Jobber’s shared tools, files, memory and schedules. Choosing a direct chat controls updates. Setup checks assigned lines and chat participants. Startup registers a listener per managed line. Review costs and access first.
2. For shared lines, [prepare `linq-contacts`](local-setup.md#prepare-software-only) before choosing the connection. At `software-ready`, have the owner handle [profile sign-in and contacts](../../../docs/linq.md#prepare-the-line) privately. A registered contact must text first.
3. For [existing signed forwarding](../../../docs/linq.md#manual-listeners), have the owner supply that line’s secret privately before review. Forwarding alone needs no CLI. Otherwise setup includes `linq-listener` once across managed lines. Review `--channel linq` and additional selections such as `--channel linq:work`. Use `--repair linq:work` for an existing selection. Share the reported credential names only. Let the user provide private inputs in their own terminal. Never inspect the private environment file.
4. Apply reviewed changes with Jobber stopped. Check each connection’s next action even if overall setup is `prepared`. If a private choice is needed, give the user `node scripts/linq-setup.mjs linq:work` with their selected connection name. A manual webhook stays under their control.
5. Use the shared `--json --start` step after approval. If no chat exists, ask the user to send one ordinary direct text from their chosen phone to that line. If sent while stopped or ambiguous, repeat setup with `--repair`. Never choose an arbitrary sender.

## Start, stop and restart

Ask the user to check `npm run status` privately. Look for `ready`, a connected listener or configured manual webhook and `bound, unverified` for updates. Have them confirm an actual reply separately.

For missing listener software, [prepare `linq-listener`](local-setup.md#prepare-software-only) and check the current listener separately from outbound delivery. If the listener failed to start, restart with approval. Run `npm run stop` before restarting. Resolve reported cleanup issues with the original key before replacing a listener. Never copy a signing secret or start a second listener.

## Diagnose the observed failure

Follow [listener recovery](../../../docs/linq.md#start-stop-and-restart) if registration fails or shutdown remains incomplete. Preserve private receipts. Obtain separate approval before any manual account change. Keep provider IDs, message content and credentials out of the transcript.

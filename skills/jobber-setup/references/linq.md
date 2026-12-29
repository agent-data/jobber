# Linq commands for recovery and automation

Use the [Linq guide](../../../docs/linq.md) for iMessage, RCS or SMS setup. These options extend the [JSON review](local-setup.md#create-personal-configuration). Each direct chat receives updates for one line. Other eligible senders, including group participants, can still use Jobber’s shared tools, files, memory and schedules.

## Choose each line and direct chat

- Include `--channel linq` for the first line or a named selection such as `--channel linq:work` for another. For a saved line use `--repair linq:work` with its actual name. Use the reported [private input names](../../../docs/linq.md#choose-your-direct-chat).
- For shared lines, [prepare `linq-contacts`](local-setup.md#prepare-software-only). Check [profile and contacts](../../../docs/linq.md#prepare-the-line) privately before connecting. A registered contact must text first.
- For [existing signed forwarding](../../../docs/linq.md#manual-listeners), supply the line’s secret privately before review. Forwarding alone needs no CLI. Otherwise setup includes `linq-listener` once across managed lines.
- With Jobber stopped, apply the reviewed choices. Check each connection’s next action even after `prepared`. If needed, run `node scripts/linq-setup.mjs linq:work` with the selected name from the checkout using Node 24+. Use [the startup command](local-setup.md#start-and-check-jobber) when ready. Startup can register listeners, resume deliveries and incur charges.

## Stop or restore updates on one line

Review `--withdraw-updates linq:work` with the exact saved name, including for a line awaiting a first text. Check all affected chats and the proposed restart before repeating the review with `--apply`. The listener and replies stay available. `--remove-destination` accepts an exact current Linq chat reference. For a changed or ambiguous selection, use the named connection. To restore the selection, review `--restore-updates linq:work` and confirm before applying. Pending deliveries may resume for the same chat. Uncertain attempts may need reconciliation. Updates saved without a destination stay unsent. Rebuild and restart to activate changes.

## Start, stop and restart

Check `jobber status` privately for a connected listener or configured manual webhook and `bound, unverified` for updates. If updates are enabled and no direct chat exists, [send the first text](../../../docs/linq.md#choose-your-direct-chat) while Jobber listens. Use `--repair` for an ambiguous selection. Verify a reply and a scheduled update separately.

For missing listener software, [prepare `linq-listener`](local-setup.md#prepare-software-only). Follow [listener recovery](../../../docs/linq.md#start-stop-and-restart) if registration fails or shutdown remains incomplete. Resolve cleanup with the original key before replacing a listener. Keep receipts, signing secrets and phone details private.

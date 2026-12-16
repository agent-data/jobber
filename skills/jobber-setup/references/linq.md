# Connect iMessage through Linq

Use the [shared setup commands](local-setup.md) with the selected checkout and `JOBBER_HOME`. The [Linq guide](../../../docs/linq.md) covers prerequisites, registration and recovery.

## Enroll the intended phone

1. Confirm the user wants iMessage. Explain that setup reads the selected chat and that startup registers a Linq listener. Explain provider charges before startup.
2. For shared lines, direct the user to [contact registration](../../../docs/linq.md#prepare-the-line). The user must register their phone with Linq before they send the first text. Never add contacts or purchase lines without approval.
3. Use `--channel imessage` during setup review. Keep Jobber stopped during enrollment. Ask the user to supply missing credentials in their own terminal. Never read the private environment file or request secrets or phone numbers in chat.
4. Use the shared `--json --apply` step after review. For `needs-enrollment`, give the user the returned instructions. The user runs `node scripts/linq-setup.mjs` privately to see the verification text and line.
5. Wait for the user to send that direct iMessage. Repeat the setup step after the user confirms the send. Never infer the owner from the first sender or a contact ID.
6. After setup reports `prepared`, review the services and costs with the user. Use the shared `--json --start` step after approval.

## Start, stop, and restart

Use `npm run status` to inspect Jobber and `listener.ready` separately. A connected listener does not prove a visible reply. Ask the user to confirm delivery on their phone.

Run `npm run stop` before a restart. This stops forwarding and verifies registration removal. Wait for a successful stop. Run `npm run start` to reuse enrollment with a new subscription. Never copy a signing secret or start a second listener.

## Diagnose the observed failure

Follow [listener recovery](../../../docs/linq.md#start-stop-and-restart) if registration fails or shutdown remains incomplete. Preserve private receipts. Obtain separate approval before any manual account change. Keep provider IDs, message content and credentials out of the transcript.

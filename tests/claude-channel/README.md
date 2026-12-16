# Native Claude channel protocol check

`check.mjs` runs a real MCP SDK client against `stdio.mjs`, a real SDK server process
using the production receiver/lifecycle. It creates no Claude session and invokes no
model. Its confirmation explicitly records client `jobber-native-sdk-check`.

Prepare an isolated PostgreSQL database through Jobber's scheduler initializer. Run
the existing `tests/notifications` Eve fixture with that database and an isolated
Claude destination. Initialize its authenticated MCP connection. Supply these variables
to `node --test check.mjs`:

- `JOBBER_SCHEDULER_DATABASE_URL`: the isolated database.
- `JOBBER_NOTIFICATIONS_CONFIG`: the selected local test destination.
- `NOTIFICATION_CHECK_ENDPOINT` and `NOTIFICATION_CHECK_PASSWORD`: that real fixture's endpoint and credential.
- `CLAUDE_CHECK_RESULT`: a private output file outside Git.

The check creates a legitimate user-authored update through Eve's public tool. It
uses actual returned identities, never inserted rows or invented host receipts. It
observes event metadata, unconfirmed state, real reconnect replay, mismatched-attempt
rejection, idempotent confirmation, and absence of replay after confirmation. Each
receiver closes its native worker/MCP/database owner; the test checks its process is
absent. The external driver must also close its owned Eve and PostgreSQL processes.

This supports the local persistence/protocol contract. It does not establish actual
Claude startup policy, visible delivery, caller-skill behavior, paid scheduled work,
follow-up or host restart. See [Claude setup](../../skills/jobber-setup/references/claude-notifications.md).

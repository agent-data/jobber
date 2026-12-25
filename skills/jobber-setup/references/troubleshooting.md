# Failure diagnosis and recovery

Read this reference when setup or operation fails. For Claude registration, connection, or caller-skill problems, use [MCP troubleshooting](claude-mcp.md#diagnose-this-connection). Start with the failed command, current configuration origins, and the service status. Keep raw diagnostics private. The user can check the recorded log paths locally.

| Observed result | Next useful check |
| --- | --- |
| Node is below the package requirement | Select an installed compatible Node executable. Change only this task's environment unless the user requests a persistent change. |
| A local Linq line or OpenCode receiver reports `software.filesVerified: false` | Follow `software.next` in the same checkout. [Review and repair only that software](local-setup.md#prepare-software-only). Check the listener or receiver separately. |
| Setup stopped during downloads | Preserve `completed`. Repeat the same scope with the unsaved features. Check the remaining downloads and approvals before following `next`. |
| An npm package is unavailable | Check the exact package version in the selected registry. Distinguish an unavailable release from an installed development copy. |
| Hindsight's environment is missing | Check `uv --version` and the selected Python executable. Resume [preparation](local-setup.md#prepare-the-installation). |
| Hindsight does not become ready | Have the user check local service logs privately for download progress or failures. For external memory, check the configured URL and `/health/ready`. |
| `pendingBuild` is true | Compare requested configuration, its origins, and native source with the last successful build. Rebuild before restarting. |
| Setup requests a missing main choice | Ask for the connection and exact model ID, then follow [model setup](local-setup.md#create-personal-configuration). Keep the original source and settings for unresolved custom selections. |
| `EADDRINUSE` | Identify the process using the reported port. Preserve unrelated services. Change the intended service's configured port when appropriate. |
| Native Workflow state already exists | Inspect the project's `.eve/.workflow-data`. Preserve existing state and resolve its intended location before rebinding. |
| Jobber cannot verify the PostgreSQL bootstrap password | Preserve the instance. Have the user check the selected home and [database recovery steps](../../../docs/storage.md#postgresql-password-and-recovery) privately. |
| A database is running outside the runtime record | Inspect its instance path and process identity. Resolve ownership instead of adopting or killing an unrelated database. |
| The recorded runtime is incomplete | Check `npm run status` privately. Use the normal stop command for recorded Jobber services before restarting. |
| Credentials appear present but a request fails | Check the provider error category and credential source privately. Presence is not authentication. |
| A local Linq listener failed to start | After any software repair, [check ownership and restart](../../../docs/linq.md#start-stop-and-restart) with approval. Check sending separately. |
| An OpenCode caller works but updates fail | Check the [exact receiver](opencode-notifications.md), its software, launch credentials and owning server separately. MCP access establishes no destination. |
| Linq replies work but updates are missing | Check the selected line and direct chat separately from the listener. Follow [first contact or repair](../../../docs/linq.md#choose-your-direct-chat). |
| Telegram is unavailable or unpaired | Check the mode, competing receivers and private pairing for that bot. Follow [Telegram recovery](../../../docs/telegram.md#check-interrupted-work). |
| An assistant lost access after restart | Check the running address, refresh only its [private registration](../../../docs/mcp.md#repair-or-remove-one-connection) and rediscover tools or the Agent Card. |
| Remote connection fails but health succeeds | Check authenticated `remote-info`, selected home, and connection configuration. Do not disable authentication to make the check pass. |

Jobber writes service logs under the selected home's `logs/` directory. Native eve logs and traces remain under the project's `.eve/` directory. Keep credentials, authorization headers, and database connection secrets out of reports.

Use the owning command's error and retained evidence to explain failures. Avoid repeated retries without a changed condition. Do not reset state, delete caches, or broadly stop processes as a setup shortcut.

For a different eve port, edit `runtime.port`. Port `0` lets eve select an available port. Managed Hindsight requires a specific port in `hindsight.url`. Rebuild and restart after these configuration changes.

When a new download or installation becomes necessary, state its scope and resource cost before obtaining any missing approval. Keep completed setup intact while resolving the remaining requirement.

Report separately whether configuration is ready, the build succeeded, services are healthy, the terminal connected, and a real conversation succeeded. Name unchecked stages explicitly.

## Investigate a missing update

1. Check the intended time window, time zone and [saved task](daily-wake-up.md#check-the-saved-schedule). For the heartbeat, check `dailyWakeUp` in `npm run status`. If it says `missing_preferences`, follow [guidance recovery](daily-wake-up.md#notification-guidance). A running worker or next-run time cannot establish a completed check.
2. With authorized evidence, distinguish admission, a completed agent turn and its decision. Only report a quiet decision when you can verify it. A cancelled or failed turn and an unavailable transcript leave different gaps. Silence alone explains none of them.
3. If the notification ID is available, ask Jobber to read the retained original with [`get_notification`](../../../agent/tools/get_notification.ts) when a conversation is authorized. Omitting the ID checks only the current turn. If the original cannot be identified, report what remains unknown. Keep private records out of setup chat.
4. Use [the saved result](../../../notifications/README.md#capture-and-identity) to choose the next action.

| Delivery | What to check |
| --- | --- |
| `blocked` | The original is saved and unsent. Check the requested destination and reason. Repair future routing with the owner. Changing preferences does not release this original. |
| `pending` | Check the selected receiver, worker and recorded attempts. A queued job can still have zero attempts. Repairing the OpenCode client can let a later attempt reach the host. Check earlier attempts before assuming nothing was submitted. |
| `uncertain` | The host may have acted. Compare its history with the retained attempt and use only supported reconciliation. Another send could duplicate the update. |
| `published` | Check the [Events subscription, cursor and replay](mcp-events.md). Publication alone gives no evidence of client processing. |
| `accepted` | Check [what the host confirmed](../../jobber/references/received-updates.md#delivery-evidence-and-recovery). An action can still be running. Ask the owner to verify the intended chat and follow-up. |

Keep the original recipient and identity. Avoid sending a replacement to another chat as a troubleshooting step.

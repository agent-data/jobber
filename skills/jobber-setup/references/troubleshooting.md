# Failure diagnosis and recovery

Read this reference when setup or operation fails. For Claude registration, connection, or caller-skill problems, use [MCP troubleshooting](claude-mcp.md#diagnose-this-connection). Start with the failed command, current configuration origins, and the service status. Keep raw diagnostics private. The user can check the recorded log paths locally.

| Observed result | Next useful check |
| --- | --- |
| Node is below the package requirement | Select an installed compatible Node executable. Change only this task's environment unless the user requests a persistent change. |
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
| Remote connection fails but health succeeds | Check authenticated `remote-info`, selected home, and connection configuration. Do not disable authentication to make the check pass. |

Jobber writes service logs under the selected home's `logs/` directory. Native eve logs and traces remain under the project's `.eve/` directory. Keep credentials, authorization headers, and database connection secrets out of reports.

Use the owning command's error and retained evidence to explain failures. Avoid repeated retries without a changed condition. Do not reset state, delete caches, or broadly stop processes as a setup shortcut.

For a different eve port, edit `runtime.port`. Port `0` lets eve select an available port. Managed Hindsight requires a specific port in `hindsight.url`. Rebuild and restart after these configuration changes.

When a new download or installation becomes necessary, state its scope and resource cost before obtaining any missing approval. Keep completed setup intact while resolving the remaining requirement.

Report separately whether configuration is ready, the build succeeded, services are healthy, the terminal connected, and a real conversation succeeded. Name unchecked stages explicitly.

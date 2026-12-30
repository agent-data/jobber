# Remove Jobber and its local data

Use full removal to start a new search from scratch. To return to your current search later, choose [Keep my data](storage.md#removing-jobber) instead. If file removal already started and the command is gone, go to [Manual cleanup](#manual-cleanup).

1. In a private terminal, run `jobber uninstall --full --dry-run`. If you skipped the short command, use the full path to `scripts/jobber` from setup in place of `jobber`. Check **Application** and **Personal data**. Reconnect the original drive if it’s unavailable.
2. Read **Delete permanently** and **Keep**. The [file review](storage.md#uninstall-preview) can include saved keys, conversations, workspace files, service logs, local memory, schedules and pending updates. A protected checkout or custom storage location can still contain private data. Preserve any work you need before continuing. Deletion bypasses Trash and makes no backup.
3. Run `jobber uninstall --full`, or choose **Remove Jobber and its data** in `jobber uninstall`. If Jobber manages Hindsight and confirms a ChatGPT login for memory, you can select **Sign Hindsight out of ChatGPT on this computer**. It starts unchecked. Other local copies using that login will need to sign in again. The option leaves remote authorization and Codex and Eve sign-ins alone.
4. Check the action and any selected sign-out just above the question. Only entries under **Delete permanently** will be deleted. Press Enter to decline or **y** to approve. Jobber stops its services, disables its login startup and verifies any required managed listener cleanup. It then checks any requested local sign-out before deleting files. If a check fails, keep the tools and original credentials, follow the repair message and review again. A local sign-out may already have taken effect.

After success, the [ordinary installer](../README.md#get-started) starts a new setup. Review anything listed under **Keep** before reusing a folder. Preserved workspace files, conversations or a database at the same location can become available again. Empty folders and [empty lock files](storage.md#interrupted-saves) can remain.

If you connected an assistant such as Claude Code or Codex, ask it to remove the Jobber MCP server. Check copied credentials, skills and update subscriptions in that assistant. Jobber leaves those settings, shell profiles, external Hindsight, provider accounts, remote history and your own webhooks alone.

## Manual cleanup

If removal stopped after deletion began, some files may already be gone. There is no automatic rollback or resumed deletion. Work privately. Logs and configuration can contain secrets.

1. **Identify the original copy.** Reconnect its drive. Use the application and personal data paths from the review. If present, the first two lines of `~/.jobber/installation` give those paths in that order. If you cannot identify a path, leave it alone.
2. **Verify shutdown.** Look for the successful stop and any required login removal in the terminal. Check the [login service](storage.md#shutdown-and-return-checks) below. In your system process viewer, compare the remaining `runtime.json` process details and paths with any running Jobber, Eve, scheduler, Telegram, Linq, Hindsight or PostgreSQL processes. A PID alone can be reused. If available, run the matching [pg_ctl](https://www.postgresql.org/docs/18/app-pg-ctl.html) with `status -D` and the exact cluster data path. Exit 3 means stopped, 4 means inaccessible. If a process or registration remains, shutdown is unclear or [Linq cleanup](linq.md#start-stop-and-restart) is unresolved, stop here. Keep the records and credentials for repair.
3. **Compare the remaining files with the review.** Remove only confirmed entries from **Delete permanently**. Preserve supplied, changed or shared checkouts, unknown files, other database instances and all link targets. Check the [storage map](storage.md#paths-and-access) for private files, including generated build settings, traces and logs. A folder name alone cannot prove ownership.
4. **Protect the return path.** For **Keep my data**, leave the private home, conversation storage, database and installation record intact. For full removal, clear the matching installation record last, only after accounting for all reviewed files. If you’re unsure which choice was approved, preserve the data.

### Check login startup without the launcher

Use the account that installed Jobber. Match the exact service name from the review and, if present, its `scripts/service.mjs` and private home arguments.

- **macOS** — Check `launchctl list` for the matching `dev.jobber.` label and `~/Library/LaunchAgents` for its `.plist`. Both should be absent.
- **Linux** — Replace `UNIT` with the exact `dev.jobber.…service` name in [`systemctl --user show UNIT -p LoadState -p ActiveState -p MainPID -p Job`](https://www.freedesktop.org/software/systemd/man/latest/systemctl.html#show%20PATTERN%E2%80%A6). Check for `not-found`, `inactive`, no main process and no pending job. Check that the file is gone from `~/.config/systemd/user` or the corresponding `XDG_CONFIG_HOME` location. An unreachable manager leaves startup unverified.
- **WSL2** — Jobber uses manual startup. Check processes inside the original Linux distribution.

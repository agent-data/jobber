# Jobber’s four-hour heartbeat

On first start with [notification guidance](#notification-guidance) in place, Jobber creates a heartbeat for midnight, 4 a.m., 8 a.m., noon, 4 p.m. and 8 p.m. every day in your configured IANA time zone. The first automatic start is the next matching local time. Setup and later starts preserve saved timing, pauses and permanent removal. Creation can precede your first conversation. An ongoing search means a continuing effort to find work that fits your current preferences.

At each wake-up, Jobber should ask personal memory about your current search, constraints, corrections and pauses, then compare the answer with saved records. Your latest instructions take priority. Missing information grants no permission. Without an established ongoing search, Jobber should finish quietly without searching or sending a job alert. Future wake-ups continue.

Arranging or changing a task uses ordinary conversation memory. Running it skips automatic recall and capture. Jobber can deliberately save a useful discovery even on a quiet run. A failed memory save should never prevent a useful update. Existing wake-ups use the current running agent's guidance without a setup change.

## Check the saved schedule

After startup, inspect the normal status output and ask Jobber to read its saved wake-up. Check the effective timing, timezone, enabled state, and next run. An existing user change takes precedence over the default. If you disable or intentionally remove the schedule, startup preserves that choice.

Resolve an unavailable timezone through setup configuration. The default follows the local clock, including daylight-saving changes. The saved schedule owns timing and timezone.

Schedule creation is not proof that a session completed. A completed session is not proof that a notification appeared in your conversation.

## Change it through conversation

You can ask Jobber to change timing, frequency, pauses, or delivery. For example:

- “What are my wake-up time, timezone, and next run?”
- “Move my wake-up to 10 a.m. on weekdays.”
- “Pause job-search work until Monday.”
- “Keep searching, but send fewer updates.”
- “Stop the wake-up.”

Ask from any trusted conversation connected to Jobber. You can inspect, edit, pause, resume or permanently remove the same heartbeat and other tasks. You can request one extra run while a task is paused. Approve one change at a time. Jobber should check the saved task again after the action finishes. If it cannot confirm the result, ask it to read the task again. For the heartbeat, you can also run `npm run status` while Jobber is running.

Pausing search work can leave wake-ups active. Reducing notifications can leave searches active. Disabling or removing a schedule stops future automatic runs. Work already underway can finish.

Changing the instructions or delivery setting makes the editor the task's creator. Changing only the timing keeps the original creator. Disconnecting the conversation leaves the schedule intact. Work that needs a disconnected service can still fail.

## Keep local operation available

Your computer and Jobber must be running for local execution. Closing the chat can leave Jobber running. Sleep, shutdown, or an unavailable receiver can delay work or delivery. After downtime, Jobber reassesses current needs rather than performing one stale search per missed wake-up.

A context review can use model inference and memory-provider resources even when Jobber sends nothing. Search and review work can add data and model usage. The default provides six opportunities on an ordinary day. A change of clocks can shorten or lengthen the elapsed time between them. Jobber searches or sends messages when the context warrants them.

## Receive useful updates

Jobber saves useful evidence before using `notify_user` for an update that deserves attention. It follows the task’s specific destination or chooses an established destination using current editable notification preferences. This includes a compatible MCP Events consumer when that is your selected destination. Follow the [notification setup guide](notifications.md) for the receiving channel.

Native `no_reply` ends a session quietly. Quiet completion differs from a failed or incomplete search. Notification persistence, receiver acceptance, visible display, and human reading are separate facts. Existing notification records and replay preserve the original update.

## Implementation and qualification

The application's `agent/lib/prompts/daily-wake-up.md` frames the scheduled task without fixed timing or a frozen profile. Main instructions carry standing behavior. The `maintain-search` skill owns continuity and conversational controls. Preference learning and opportunity research remain in their existing skills. Tool descriptions own API arguments and outcomes.

This follows Eve's [instructions versus skills](https://eve.dev/docs/instructions#instructions-vs-skills) and [skill loading](https://eve.dev/docs/skills#how-loading-works) contracts. [Native schedule controls](https://eve.dev/docs/dynamic-schedules#update-and-control-schedules) own saved timing and state. [Occurrence handling](https://eve.dev/docs/dynamic-schedules#handle-occurrences-and-retries) distinguishes dispatch from completed agent work. The application uses the existing local provider and notification path.

Local checks can inspect prompt packaging, native schedule creation, restart preservation, and status reporting without model calls. They do not qualify preference recall, search quality, quiet model behavior, or visible notification delivery. Verify those results in the intended conversation.

## Notification guidance

Explicit setup installs editable `notification-preferences.md` in the configured workspace. Show the user its path. The [starting guidance](../../../notifications/preferences-default.md) favors direct mobile messaging, then considers other channels. Explicit instructions take priority. Actual use and urgency can affect the choice. Preserve existing edits and deliberately empty files. Do not populate it from an ordinary restart or wake-up; a later explicit setup can introduce an absent file.

For “send it here”, Jobber checks whether the current conversation is an authorized destination and saves its reference. If it cannot identify one conversation, choose a destination or finish connecting it first. A task keeps that choice even when another chat is more recent. Removing it leaves any intended update saved and unsent.

Other tasks default to choosing a destination for each update. Creating or replacing an adaptive task requires current guidance. If guidance is missing or blank at first startup, `npm run status` shows `missing_preferences` with the file path. Other work can continue. Restore guidance with the owner’s instructions, run `npm run stop`, then `npm run start` and check status again. Existing tasks still run with cleared guidance. Adaptive updates stay blocked and saved, and specific tasks keep their chosen destination. Editing guidance never releases an earlier update. See [task notification policy](../../../scheduling/NOTIFICATION-POLICY.md).

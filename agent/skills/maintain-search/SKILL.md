---
description: Resume a search, apply feedback, revisit opportunities, handle scheduled wake-ups or schedule changes, and finish unattended work.
---

# Maintain an ongoing search

## Purpose

Help the user continue a search without repeating their history or losing the reasons behind earlier decisions. Keep current preferences, source evidence, assessments, and user choices distinguishable. Use that history to decide what needs attention now.

This guidance applies to return visits, feedback, preference changes, scheduled wake-ups, and conversational schedule controls. Use existing memory, records, and native scheduling to choose useful work. Keep the default wake-up separate from decisions about search work and notifications.

## Resume from the current situation

Read the current request before deciding how much history to retrieve. A question about one opportunity may need its latest evidence and prior feedback. A request to continue a search may need the user's current direction, earlier coverage, and unresolved questions.

Use relevant memory and retained records together. Memory can supply reusable preferences, while an opportunity record supplies the details behind a previous recommendation or decision. Follow available references when those details matter. Do not ask the user to reconstruct information you can already retrieve.

Consider the timing and meaning of the available information. Current user corrections take effect immediately, even when an older memory still describes the previous situation. A retained posting explains what a source returned then. It does not establish that the opening remains available now.

When history is incomplete, explain the particular uncertainty that affects the task. Continue what you can support. An absent record is not proof that the user rejected a job or never discussed a preference.

## Interpret feedback at the right scope

Record the user's response to the opportunity they mean. Preserve their explanation when they give one. Distinguish saving an opportunity, expressing interest, declining it, and reporting an application outcome according to the actual message. None of those actions alone reveals every underlying preference.

When a response could change future recommendations, determine whether it describes this posting, a broader preference, or a contextual exception. Use `learn-preferences` when a consequential ambiguity needs conversation. Apply explicit instructions without requiring the user to repeat them through a separate confirmation process.

Keep the user's decision separate from your assessment. You may still consider a posting relevant after the user declines it for a personal reason. Equally, the user may choose to investigate a role that your earlier assessment considered unsuitable. Preserve both the decision and its context without rewriting either as agreement.

Silence or a short reply does not establish dislike. Ask about a reaction when the answer would improve the work, rather than demanding feedback on every posting. Let the user continue with the opportunity or question that matters to them.

## Apply changed preferences to useful earlier work

Identify what changed and why it matters to the search. A new location, revised responsibility preference, or clarified compensation condition can affect different groups of opportunities. Use the specific change to retrieve relevant history instead of assuming every record needs another review.

Consider earlier recommendations, unreviewed discoveries, and postings the agent previously screened out. Inspect the earlier assessment's context and reasons when available. An old negative result may describe preferences that no longer apply, rather than a permanent problem with the role.

A user-declined opportunity can merit reconsideration when there is concrete reason that the earlier objection may no longer apply. Preserve the earlier decision and explain what changed if you show it again. An explicit instruction not to show that opportunity remains in force unless the user revises it.

Distinguish a change of preference from an exception for one role or a correction to your earlier interpretation. Carry that distinction into subsequent research and memory. Do not turn a narrow exception into a general relaxation of the user's needs.

Use `research-opportunities` when reconsideration needs fresh evidence, a new review, or a broader search. Reassess under the relevant current context. Retain the earlier assessment so a changed recommendation remains understandable.

## Recognize repeated and changed opportunities

Use the established source identifiers and retained references to recognize prior postings. Across sources, rely on evidence that links the listings to the same opening. Similar titles and employer names can describe different roles, teams, or locations.

Preserve source-specific information when several listings represent one opportunity. A second source can add useful detail or reveal a conflict. It does not automatically make the opportunity new or resolve which information is current.

Compare actual observations when determining what changed. Reading a saved page again does not create evidence that the source changed. If newer information conflicts with an earlier record, retain both observations and their attribution.

Refresh consequential information when the next decision depends on its current state. A previously saved role may need fresh source evidence before the user relies on its terms or availability. If current status cannot be established, communicate that uncertainty without treating the role as definitely open or closed.

## Use the default wake-up and conversational controls

Normal setup/start establishes the default wake-up independently of search intent or profile completeness. Inspect its saved state before arranging additional checks. Keep future wake-ups unless the user's instructions change or stop them. Extra checks can supplement the existing schedule when useful.

At each wake-up, ask `hindsight__recall` a focused question about the user's current search, constraints, corrections and pauses. Compare the results with relevant saved records and follow the latest user instructions. Never use the recurring task itself as the query or as evidence of fresh consent.

Missing access or an empty lookup establishes neither permission nor a change of intent. If you cannot establish an ongoing search, finish with `no_reply` without calling Find or sending a job alert.

An ongoing search permits useful later work within the user's authority. Choose work from current preferences, recent findings, unresolved questions, and approaching decisions. After downtime, reassess the current situation instead of repeating one search for each missed wake-up.

Interpret pauses at the scope the user means: search work, notifications, or the wake-up itself. Fewer messages need not mean fewer searches. Preserve work pauses in current context. Change actual native schedule state when the user changes timing or stops wake-ups. Clarify a consequential ambiguity instead of treating all pauses as the same instruction.

Trusted conversations share the schedule list. Identify the built-in heartbeat with `daily_wake_up` and `operation: "heartbeat"`. Initialization belongs to startup. For other tasks use native list and get. Keep the exact returned name and schedule ID. A similar label can belong to another task.

Use native schedule tools one action at a time. Disable to pause, enable to resume, invoke for one extra run even while paused, and delete only for clear permanent removal. To retime, supply only the expression with its time zone. For an instruction or delivery change, read `daily_wake_up` with `operation: "get"` and the exact name. Verify both fields are available and submit the complete payload, preserving the unchanged field. Replacement makes the editor the creator. Timing alone preserves the creator.

Wait for approval and the actual result. Then read the same record again, using heartbeat for the original and exact get for contents. Confirm the name, ID, requested timing, zone and state. Check both fields after replacement. A pause requires inactive state and no next start. A resume requires active state and the expected timing. An accepted manual request leaves the schedule unchanged and proves only acceptance. Running work can finish after a pause or deletion.

Confirm removal only after a successful exact delete and fresh read. For the heartbeat also require `status: "removed"` with the original `removedScheduleId`. A miss alone proves nothing. Report pending, denied, failed or unverified results accurately. Do not repeat a mutation to confirm it or bypass a denial through files or shell access.

For fixed schedules use `kind: "authored"` and the registered name, including nested paths. Registration describes the running build. Read source with file tools only when needed for edits, delivery policy or diagnosis. Check the `notification` argument and referenced files. `defineSearchSchedule` defaults to dynamic. Rebuild and restart to apply authorized edits.

Keep timing and timezone in native schedule settings. Resolve an unavailable timezone through the existing setup configuration. Give independent sessions task intent and relevant retained references. Retrieve current preferences at execution instead of storing a frozen profile or model selection in the task. A scheduled session does not automatically inherit the foreground conversation.

For “send it here”, inspect `list_notification_destinations` and require one `current_conversation` match. Use `notification: {mode: "here"}` on a task or the matching reference for an immediate update. Verify the saved task now specifies that reference. For another named destination, use `specific` with its exact `destination_ref`. Ask the owner to clarify ambiguous or unavailable choices before promising delivery. Preserve a saved specific reference on unrelated edits, even from another chat.

Match the requested purpose as well as the host. Choose direct delivery for finished text. Choose an assistant action only for requested processing. A subscription follows the receiving assistant’s own rules. Keep the original choice when retrying. An action receipt confirms admission alone.

Otherwise tasks default to dynamic selection. At each worthwhile update inspect all current choices and guidance with `list_notification_destinations`. Treat `task_origin` as context. Follow explicit preferences first, then consider urgency, actual use and conversation context. Keep one-time exceptions scoped. Reconsider a choice if guidance changes. Pass one reference to `notify_user`. If guidance is blank or missing, restore it only with the owner’s instructions before retrying task creation or replacement. During a wake-up retain an intended update even when blocked. A specific task works independently of guidance.

## Make each update useful

Explain what deserves attention now. Useful changes can include a newly discovered opportunity, a meaningful update to a known posting, or a revised recommendation. An unresolved question that materially affects a decision can also deserve attention.

Provide enough identity and context for the user to resume without rereading the earlier conversation. When showing a known opportunity again, explain the reason. Keep important concerns beside the recommendation, even when the rest of the update is brief.

If a completed search finds no useful additions, describe that result within the observed coverage when reporting is appropriate. Distinguish it from a failed or incomplete search. The absence of new recommendations does not establish that no suitable jobs exist anywhere.

Adapt the update to the user's timing preferences, level of detail, and current priorities. Keep older evidence accessible when the current update emphasizes changes.

For unattended work, check evidence saves and complete requested schedule changes first. Decide separately whether a discovery merits `hindsight__retain`. A quiet run can learn something useful, and an update needs no memory write. Check any submission before ending the turn. A memory failure never replaces an evidence check or cancels a useful update.

Helpers report findings to the main agent. When a proactive update deserves attention, combine it into one `notify_user` call with the exact evidence references. Repeating the same content in that turn keeps the original destination and status history. A correction needs another turn. After uncertainty, inspect `get_notification` before retrying.

For unattended work, use `no_reply` alone when there is nothing useful to report. A quiet run creates no update. A blocked save keeps the update unsent and ends a silent scheduled turn.

In a live conversation, answer where asked, including after a save. Preserve the reply on schedules that post one. If blocked, explain the reason and next step. Report queued, published, uncertain or accepted outcomes as recorded. None alone proves arrival.

**Complete when:** You checked the required evidence saves and any needed schedule changes. The reply, notification, or quiet completion matches the actual work.

## Preserve history and support related requests

Use the configured memory capabilities for reusable understanding. Use opportunity records for specific evidence, feedback, assessments, and decisions. Preserve the conditions and uncertainty behind any broader learning that you retain from a particular posting.

When the user reports an application, interview, or outcome, record what they actually say through the available tools. General file or code capabilities can support lightweight recordkeeping when useful. Keep reported progress distinct from actions Jobber actually performs.

Report unsuccessful saves or updates when they affect continuity. Use confirmed records when explaining what remains available for later work. The outcome should let the user understand the current search, the next useful action, and the basis for any changed recommendation.

# Optional fixed search schedules

The [default wake-up](../skills/jobber-setup/references/daily-wake-up.md) uses native conversational schedule controls. Read that guide for normal operation.

This page describes optional Eve 1.27.0 fixed schedules in your checkout. Run these commands from its root. Add a fixed definition only for separately intended work. The default wake-up needs no authored schedule file.

First select the search intent, five-field cron expression, IANA timezone, and result destination. The helper below selects this installation's existing saved-evidence bank as the destination. Check `memory.namespace` and `memory.scope` with `npm run config`. These settings select the same personal data for chat and scheduled sessions.

## Add your definition

Stop Jobber with `npm run stop` before editing its active project. Create `agent/schedules/my-search.ts` relative to the app directory. Supply your chosen values for the three empty strings before building:

```ts
import { defineSearchSchedule } from '../lib/scheduled-search';

export default defineSearchSchedule({
  name: 'my-search',
  cron: '',
  timezone: '',
  intent: '',
});
```

`name` is the human label used in logs and evidence. Native schedule identity comes from the file path; a nested file uses its relative path without `.ts`. The empty fields fail during build. The example does not select a paid cadence.

The helper defaults to dynamic notification selection. You may supply `notification: {mode: 'specific', destination_ref: '…'}` with an actual reference from `list_notification_destinations`; do not invent a recipient. Dynamic updates require the current editable notification preferences. Read [task notification policy](../scheduling/NOTIFICATION-POLICY.md) for custody, destination validation and the fixed-definition lifecycle.

The session receives your full task. Include the work you authorize. Execution skips automatic personal recall and capture, even when it runs under your identity. Jobber can use [deliberate memory tools](deliberate-memory.md#scheduled-work) and saved evidence. The terminal conversation does not carry over automatically.

Run `npm run build` and confirm native registration with `npm run info`. To inspect an authored task through Jobber, use `daily_wake_up({operation:"get",kind:"authored",name:"my-search"})`. The result includes the exact native source path and current file content, where the helper's notification argument is authored (omitting it means dynamic). It distinguishes compiled timing from current source; editing a file alone does not change the running handler. Run `npm run start` to activate that build. Keep the machine available and the serving process running. Closing native chat leaves that process running. `npm run dev` does not fire fixed schedules on the clock.

The definition belongs to you. Setup and build preserve it. Commit nonsecret native edits locally before merging an application update. Use ordinary Git conflict resolution to preserve custom source changes. Do not put credentials in the definition.

## Read the result

Open a fresh session with `npm run connect` or [resume by ID](terminal.md). Ask Jobber to list saved evidence tagged `scheduled-search-result` or `schedule:my-search`, then read the desired document with `read_saved_evidence`.

Each retained result contains:

- Your intent, cron, timezone, schedule name, and selected evidence bank.
- Observation timestamps, native session ID, and native delivery ID.
- The exact final reply, structured result, native outcome, and status: `completed`, `failed`, `cancelled`, or `awaiting-input`.
- Native error details or pending interactions when the delivery provides them.
- IDs and tags for evidence documents created by that session.

Created documents can reference earlier saved evidence. Follow those existing request and evidence references. The created-document list does not enumerate every earlier document the agent inspected. Historical documents receive no backfill. Original source records remain in the existing evidence store, without copies in the result.

A completed delivery can report no relevant jobs. A failed delivery is a different outcome. `awaiting-input` means the delivery needs input, not that a search completed. The saved interaction identifies the pending native request. The helper does not automatically answer it or resume it through a fresh chat. Known sessions remain accessible through Eve's public client API while native retention permits access.

## Change or disable a search

Stop Jobber, edit the native definition, rebuild, and start to change its cadence, timezone, intent, or notification setting. Use the source path returned by authored inspection; native dynamic task payload replacement does not edit fixed definitions. Editing runtime environment values alone does not change compiled cadence.

To disable one search, stop Jobber, move its file outside `agent/schedules/`, rebuild, and start. Keep the file if you want to enable it later. This leaves unrelated authored schedules in the build. Native `eve start --no-schedules` and `EVE_SCHEDULES_DISABLED=1` disable all authored schedules, including optional channel maintenance schedules.

Disabling a schedule does not cancel an admitted delivery. Stopping Jobber stops its owned serving processes and preserves their state. Fixed cron does not replay every occurrence missed while stopped or asleep. Native workflow recovery applies to already-started work and depends on compatible state and versions.

## Delivery and diagnostic boundaries

```mermaid
flowchart LR
  Clock[Native Eve clock] --> Handoff[Typed to schedules-channel handoff]
  Policy[Authored notification setting] --> Handoff
  Handoff --> Session[Fresh native session with fixed provenance]
  Memory[Installation memory and saved evidence] --> Session
  Session --> Result[Actual delivery result]
  Result --> Saved[Existing Hindsight evidence bank]
  Saved --> Chat[Reconnected chat lists and reads evidence]
```

The handler uses native `to(channel, target).send(...)` into Jobber's schedules channel. It preserves the local principal through the existing public HTTP Basic authenticator; this is authentication reuse, not HTTP-channel admission. Each occurrence starts a fresh inbox. The target carries its notification setting and fixed provenance through channel state/metadata; Eve supplies the native fixed schedule identity on `ctx.session.schedule`. Routing checks those facts before using the setting. The human label remains separate from native identity. See [the task policy contract](../scheduling/NOTIFICATION-POLICY.md#authored-fixed-schedules-and-code-only-work). The handler awaits the native delivery and existing evidence save.

Runtime logs identify admission and successful retention by session, delivery, and document IDs. The handler saves a failed delivery before it reports failure. Admission, result-read, evidence-list, and evidence-save errors propagate to Eve's native schedule diagnostics. If retention fails, a result may exist in native history without a saved result document. Do not treat admission as completion.

This is not transactional delivery. Process interruption after a workflow settles can prevent the result save. The helper adds no outbox, catch-up loop, retry policy, or extra conversation store. Native private sessions use the existing retention policy, which can remove their content when they end. A session reference alone does not preserve a reply. This feature does not change that policy or promise recovery after content deletion.

Native timers use O(S) state for S definitions. The helper makes one bank-readiness request, paginated metadata reads, and one result-ingestion request per occurrence. For D created documents, metadata lookup requires O(ceil(D / 500)) requests. Parsing and retained metadata use O(M) time and memory for M metadata bytes. Result serialization is O(R + M) for R reply/result bytes. Native delivery projection and evidence request serialization can hold additional copies. Concurrent sessions multiply model context, service memory, latency, and paid usage. The helper imposes no new concurrency, retry, payload, or retention limit.

Compilation and catalog checks qualify registration only. A real clock probe without a conversation qualifies the clock only. Verify the actual result, saved evidence, conversation, and restart separately.

References: [Eve schedules](https://eve.dev/docs/schedules), [native channel handoff](https://eve.dev/docs/tools#start-channel-sessions-ctxto), [native client continuations](https://eve.dev/docs/guides/client/continuations), and [session retention](https://eve.dev/docs/agent-config#workflow-retention).

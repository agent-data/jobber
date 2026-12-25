# Real one-shot restart journey

This isolated test exercises Eve public `schedules(collection).create/get` through an authenticated channel tool, real Agenda 6.2.8/PostgreSQL backend 3.0.8 storage, and autonomous delivery through the patched public channel operation. It creates code-only work; no model, Find, notification, personal database or user credential is used.

The test provider implements one-shot create and get operations. Other operations fail explicitly. Jobber itself uses the [pg-boss provider](../../scheduling/README.md).

```mermaid
sequenceDiagram
  participant T as Test client
  participant E as Eve public channel/tool
  participant P as Agenda/PostgreSQL
  participant A as Restarted Agenda consumer
  T->>E: Authenticated public schedule create/get
  E->>P: Persist opaque payload, creator, target and requested UTC time
  Note over E,P: Stop Eve and PostgreSQL, then restart both
  A->>P: Claim the saved due job
  A->>E: Authenticated stored job reference
  E->>P: Read delivery and verify current persisted identity
  E->>E: Load current collection; revalidate creator; await callback
  E-->>A: dispatched after callback work and dispatched event
  A->>P: Native completion state
```

`run.mjs` creates its own PostgreSQL data directory under `PROBE_EVIDENCE` and binds dynamically selected loopback ports. It creates a one-shot using Eve's required minute-precision local datetime with `timezone: UTC`, stops the entire fixture, restarts without a management warm-up or user message, then starts the Agenda consumer. It asserts authentication, exact opaque payload, creator, schedule/occurrence IDs, intended time and completion ordering. A read-only SQL capture explains the actual retained job after delivery. Finally it closes provider connections, drains Agenda, stops the owned PostgreSQL process and verifies owned Node process groups and listening ports are absent. Test observation deadlines are fixture timeouts, not runtime scheduling limits.

Copy this fixture into a new private directory. Run `npm ci` there. Apply the [Eve distribution patch](../../patches/distribution/eve+1.27.0.patch) to the copied project with `git apply` from its root. Use Node 26.14.0 and an existing PostgreSQL 18.7 installation.

```sh
PROBE_EVIDENCE=/absolute/new-owned-evidence-directory \
PROBE_PG_BIN=/absolute/postgresql-18.7/bin \
node run.mjs
```

Do not reuse an existing evidence/database directory: `initdb` must initialize a new owned test database. The fixture creates a random local authentication password in memory and passes it only to its owned children; it is not logged. `PROBE_DATABASE_URL` is an isolated local trust-auth connection, not a personal secret. Source and evidence remain separate.

## Completion evidence

The callback returns synchronously after registering work. A queued microtask records `schedule.returned` with the actual `pending` flag; the work resolves through Node's `setImmediate()` promise in a later event-loop phase. The journey requires `pending: true`, then the presence and order of `schedule.returned → schedule.awaited → occurrence.dispatched → consumer.completed`. Missing events fail explicitly before indices are compared. This checks pending work without elapsed-time assumptions or an arbitrary sleep.

[Eve's completion contract](https://eve.dev/docs/dynamic-schedules#handle-occurrences-and-retries) and the [1.27.0 dispatcher](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/channel/schedule.ts#L183-L234) require registered work to settle before dispatch. The observation uses Node 26.14.0's [microtask contract](https://nodejs.org/api/globals.html#queuemicrotaskcallback), [promise-based immediate](https://nodejs.org/api/timers.html#timerspromisessetimmediatevalue-options) and [documented event-loop phases](https://nodejs.org/learn/asynchronous-work/event-loop-timers-and-nexttick): a microtask runs after this synchronous callback returns, before the deferred work. The extra flag, promise and event use constant memory/work per occurrence; ordering checks remain linear in the small event log. This demonstrates code-only callback completion, not eventual agent-session completion.

The fixture also waits for its exact owned process group to disappear after its child exits, using the existing bounded observation helper. Two real attempts observed the group still present at the immediate exit check and absent on independent follow-up. Node's [child exit event](https://nodejs.org/api/child_process.html#event-exit) covers the child, while [detached processes](https://nodejs.org/api/child_process.html#optionsdetached) form a process group whose children may outlive that leader. Polling this group preserves the cleanup assertion without treating leader exit as group completion; it adds constant-memory polling only during shutdown, with the existing fixture deadline. The observed transient `EPERM` remains unconfirmed and its count is retained; only `ESRCH` proves absence, following [Apple's POSIX-compatible signal-zero and error semantics](https://developer.apple.com/library/archive/documentation/System/Conceptual/ManPages_iPhoneOS/man2/kill.2.html). A persistent permission error reaches the existing deadline rather than passing cleanup.

## Meaning and costs

- [Agenda's public creation/query/lifecycle source at 6.2.8](https://github.com/agenda/agenda/blob/2b51bbe6f46ec4f65e3cc44c004f91eab680c996/packages/agenda/src/index.ts) and [PostgreSQL backend ownership](https://github.com/agenda/agenda/blob/2b51bbe6f46ec4f65e3cc44c004f91eab680c996/packages/postgres-backend/README.md) govern connection, `queryJobs`, `Job.save` and native drain behavior. Eve-side management connects storage without starting a timer consumer; the external owned consumer starts and drains Agenda normally. A management-only backend is disconnected explicitly because Agenda `stop()` returns early if it never started.
- [Eve timing validation](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/schedules/runtime/validation.ts) resolves the accepted time representation. This UTC-only fixture stores the corresponding absolute intended time at creation. The one-shot's native persistent job ID identifies its one occurrence; it is **not** a recurrence solution.
- [Eve's provider/occurrence contract](https://eve.dev/docs/dynamic-schedules#handle-occurrences-and-retries) and [idempotent caller intent](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/) require stable identity for a retry and different identity for later occurrences. The callback does not start a session and no exactly-once assertion is made.

Payload JSON is stored once in Agenda's job data, then read and parsed across the provider/HTTP/Eve boundary. CPU, transfer and live memory grow with payload bytes and simultaneous deliveries; JSON processing can make overlapping copies. This one-job fixture does not measure large-input/concurrency behavior. It adds no custom queue, schema, occurrence ledger, scheduler or provider lifecycle to Eve.

With unpatched Eve, the restart succeeded but delivery failed because Eve lacked the delivery method. With the maintained patch, the callback and its registered work completed.

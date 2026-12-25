# Native MCP continuation

Jobber uses eve 1.27.0 with the maintained scheduling and MCP patch. Its authored
`agent/channels/mcp.ts` publishes the full agent at `/eve/v1/mcp`, with the existing
launcher-managed Basic credential and stable `jobber-local` owner. Native MCP keeps
raw tools and runtime skills unpublished by default.

The patch adds ordinary messages to an existing owned invocation. The public tools
are `agent_start`, `agent_send`, `agent_get`, `agent_update`, and `agent_cancel`.
Start and send return the exact native `deliveryId`. Send accepts text, the existing
`invocationId`, and optional native `turnPolicy`: `steer` by default or `queue`.
Both text inputs retain the upstream 64 KiB UTF-8 bound. The native session engine
owns admission, steering, queues, retries, persistence, and execution.

`agent_get` retains its existing latest-state behavior when `deliveryId` is omitted.
A supplied delivery selector returns that delivery's associated turn, including its
answer, current interactions, activity, and failure. `turnId` can be shared by
multiple deliveries. Delivery settlement can remain `awaiting-input` after an answer
resumes its turn. The selected result therefore follows the current turn, not the
first delivery settlement. Relevant task interactions come from the native turn
waiting selector and task ownership, rather than a display field's latest-turn fallback.
Completed historical turns retain their own outcome if later work fails. A session
that ends before an unfinished selected delivery/turn produces a result reports that
failure. An ignored delivery without a turn reports its native outcome and reason,
with no invented answer.

Additive fields are `deliveryId`, `turnId`, `deliveryStatus`, `deliveryOutcome`, and
`deliveryReason`. The observation statuses are `unobserved`, `admitted`, `consumed`,
and `settled`. **Unobserved means pending admission or unknown.** A caller must retain
the IDs from the successful start/send response. An arbitrary ID does not prove
acceptance. An open conversation returns a nonterminal `working` polling state,
with an explicit uncertainty message and no prior result. A closed conversation
ends that wait with an unavailable-result error. There is no new receipt store,
timeout, polling cap, or invalid-reference oracle.

Authentication and owned-invocation lookup precede selection. Send uses native
fixed-session attachment after that lookup, so a retired continuation address cannot
silently create a replacement. Missing, inactive, expired, and stranded conversations
produce actionable errors. Mutating calls have no automatic retry or exactly-once
promise. A tool-operation error can occur after admission. Its details can establish
rejection; otherwise acceptance remains uncertain. Update still answers the current complete pending batch. Cancel retains
native current-turn behavior, including terminal early return and retained queued
messages. Neither operation accepts a delivery selector.

## Contracts and implementation evidence

The source patch targets upstream `bd0675e1ea9dce68eddf63a6c2763963d7da9b9c`.
The official [MCP channel](https://eve.dev/docs/channels/mcp),
[fixed session contract](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/channel/session.ts),
[route admission receipt](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/channel/route-args.ts),
and [owned invocation lookup](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/hosts/workflow/invocation/owned-run.ts)
justify extending the native interface without another session framework.
[MCP stateful tools](https://modelcontextprotocol.io/specification/2026-07-28/server/tools#stateful-tools)
provide the explicit application-handle pattern, independent of transport lifetime.

The pinned [delivery/turn contract](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/docs/concepts/sessions-runs-and-streaming.md)
explicitly establishes unobserved ambiguity and resumed turns. Native
[waiting/activity selectors](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/protocol/session-projection/ui-selectors.ts)
and [ownership](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/protocol/session-projection/tree.ts)
supply turn/task scope. The [existing invocation](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/hosts/workflow/invocation/workflow-execution.ts)
remains the unselected read/update/cancel owner. The separate selected projection
avoids changing legacy callers. It duplicates some result-to-wire mapping to keep
that compatibility boundary explicit.

The retained event stream is folded once per read. Selection adds an O(1) delivery
lookup but retains the existing event-byte memory and repeated-poll cost. Native
waiting selectors traverse ownership and retained rows. Returning compact selected
state avoids full transcript copies; reply text and structured MCP content still
incur serialization copies. No cache or retention change is selected.

## Selected input and terminal failure

Native waiting has two relevant forms. The interaction form supplies relayed task
questions and sign-ins directly. The work form supplies the tasks that currently
hold the turn. Selection combines those rows with directly owned turn interactions.
It uses native ownership rather than an interaction's display-only turn fallback.
Idle tasks remain independent of the turn that first started them.

The existing update boundary accepts the latest nonempty open question batch for
the entire conversation. Selected reads expose that complete batch when it contains
relevant input. They never return a subset or combine older question batches.
Relevant sign-ins remain separate from the answer batch. When a newer unrelated
batch blocks selected questions, the selected result stays working and directs the
caller to read current conversation input without a delivery selector. The caller
resolves that input and resumes following the original delivery.

These choices follow the pinned [waiting selector](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/protocol/session-projection/ui-selectors.ts),
[batch grouping](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/protocol/session-projection/ui-selectors.ts),
and the unchanged invocation update owner linked above. Native
[relay ownership](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/harness/session-machine/transitions.ts)
permits requests after the serving call settles while its task remains running.
Thus a current batch is not necessarily part of the selected turn. Reusing the
native batch keeps validation and replay semantics aligned without a second queue.

A failed session closes its open turn as cancelled and retains the error on the
session. Selection reports that failure when the cancellation and failed session
share a defined event-line position and the turn has no explicit ending cause.
The native error retains its code, message, hint, and support identifier through
the existing public mapper. Earlier terminal outcomes retain their own result.

The [session failure contract](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/protocol/session-events/families/session.ts)
and [cascade](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/harness/session-machine/cascade.ts)
establish that closure relationship. [Cancelled turn facts](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/harness/session-machine/cascade.ts)
share a [line](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/protocol/session-lines.ts)
with the terminal session fact. [Folding](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/protocol/session-projection/fold.ts)
preserves an earlier settlement. A matching session cause alone is insufficient:
[finalization](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/execution/session/finalization.ts)
can name an already settled latest turn. Requiring a turn cause would also lose
[stranded-session failures](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/hosts/workflow/session-inbox/end-stranded-session.ts),
whose native cause can be a policy or reset delivery.

These are verified source contracts, not observed conversation results. The
correction adds O(R + B + S) selection work and temporary space for relevant rows R,
current batch B, and sign-ins S after the existing fold and ownership traversals.
Failure attribution adds constant work. It adds no events, persistence, retention,
network requests, polling limits, or automatic retries. Native build and installed
schema checks establish packaging only. Use a real client session to
exercise native input and failure paths.

## Validation boundary

The [no-model contract fixture](../tests/mcp-contract/README.md) observes real native
HTTP discovery and schema validation. The unchanged package exposes four tools;
the installed generated patch exposes five. Exact source/native package deltas and
installation hashes are recorded with the maintained patch. The scheduling extension is rebased and qualified alongside this MCP extension.
The [MCP execution factory](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/channels/mcp/index.ts#L508-L535) supplies the route’s fixed-session attachment function through the workflow host. The request determines both agent and owner on each lookup. Follow the [wire schema](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/channels/mcp/index.ts#L774-L835) for sign-ins. A pending sign-in appears under `input_required`.

A local client [check](../tests/trusted-callers.mjs) admitted two messages to the same invocation across restart, returned distinct turn IDs and recovered an earlier selected result. A hook cancelled each turn before inference. [Upgrading Eve](../docs/storage.md#upgrading-eve) can leave the old invocation readable but unable to continue. Neither check establishes selected answers, live steering or queueing, input resumption, external client compatibility or task failures.

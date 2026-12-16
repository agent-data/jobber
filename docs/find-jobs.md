# Typed Find jobs in Jobber

Jobber uses the [published agent-data SDK 0.3.0](https://www.npmjs.com/package/@agent-data/sdk/v/0.3.0) and its typed `find.jobs` operations. See the [release source](https://github.com/agent-data/agent-data-js/blob/49d2a046c0c7c4666a728111b6a6d34794afa2e9/components/sdk/src/jobs.ts).

## Published SDK installation

Run [the normal installation](../README.md#get-started) once. Follow the [SDK maintenance guidance](https://github.com/agent-data/agent-data-js/blob/49d2a046c0c7c4666a728111b6a6d34794afa2e9/COMPATIBILITY.md#maintenance) when updating the pin. Generate the application lock with npm in a clean source directory. Check the SDK’s [resolved URL and integrity](https://docs.npmjs.com/cli/v11/configuring-npm/package-lock-json/#packages) against [npm](https://registry.npmjs.org/@agent-data%2fsdk/0.3.0). Reinstall with `npm ci` and rebuild before testing. A version string alone cannot distinguish the release from a local build.

## Client and tool responsibilities

[Load SDK code inside a tool or helper](https://eve.dev/docs/guides/deployment#keep-the-bundle-small) so discovery and unrelated calls can run without initializing a client. Jobber reads credentials when an operation needs them. The SDK owns authentication, requests and polling. Jobber passes [Eve’s cancellation signal](https://eve.dev/docs/tools), saves evidence and returns the requested result.

Source listing and remote cancellation use [data-only responses](https://docs.agent-data.dev/integrations/typescript/#responses). Keep the default throwing behavior so the [Find error handler](find-error-boundary.md) can preserve recovery fields. Page and detail reads also need response metadata. A resumed search uses its accepted ID. Reuse a supplied idempotency key only with identical criteria. An ambiguous submission without an ID or key cannot be safely deduplicated by a new tool call.

## Contract decisions

| Decision and owner | Contract and established pattern | Consequence |
| --- | --- | --- |
| Typed board criteria in `find_jobs` | SDK 0.3.0 `JobSearchCriteria`, generated from the producer contract. [Eve tools](https://eve.dev/docs/tools) describe Zod validation and inferred inputs. | Required keywords/location and optional structured criteria replace query essays, arbitrary filters, and fast mode. Source labels stay extensible. An explicit empty source selection is invalid upstream. No new product restriction is added. |
| SDK-owned waiting in `postings.ts` | SDK `search`, `waitForSearch`, `getPage`, and `onSearch` contracts. [Google long-running operations](https://google.aip.dev/151) separates acceptance from completion. [Azure cancellation guidance](https://azure.github.io/azure-sdk/typescript_design.html#long-running-operations) separates stopping polling from remote cancellation. | No custom polling loop or automatic retry. `find_jobs` submits once. `resume_job_search` uses a known ID. `cancel_job_search` explicitly requests best-effort cancellation. A failed operation can have a successful HTTP status read. |
| Recoverable evidence in `postings.ts` | SDK awaits `onSearch` before waiting. See [eve tool errors](https://eve.dev/docs/tools) for failure handling. The existing Hindsight evidence store owns persistence. | Retain one accepted/recovered search record before waiting, not every poll. A supplied idempotency key remains in evidence and errors. Hook/persistence failure stops the tool visibly. Additional Hindsight ingestion adds latency and indexing cost. No new store or memory provider is introduced. |
| Plain retained records in `saved-find.ts` | SDK `JobPage`, `JobBasicRecord`, `JobFullRecord`, and `NativeJobRequest`. [TypeScript narrowing](https://www.typescriptlang.org/docs/handbook/2/narrowing.html#discriminated-unions) supports explicit format branches. [Eve tools](https://eve.dev/docs/tools) require serializable output. | New full pages remain unchanged in evidence. The first view returns basic facts, identity, source outcomes, and references. Exact reads expose descriptions, canonical data, and collected details. Historical pages retain their annotation shape. |
| Native detail binding in `postings.ts` | SDK `apis.open(apiHandle)` then `request(operation, inputs)` accepts the returned operation and grouped inputs. | New `detailRequest` values pass directly to the native client. Historical `detail_request.api_handle` is renamed only at the call boundary. Saved details remain reusable. Reviews receive the original selected evidence. |
| Separate identity namespaces in `source-identity.ts` | Distinguish observation IDs, native IDs, and canonical source handles. Retained older pages provide API UUIDs. | New tags use `source-handle:HANDLE` and `source-posting-handle:[HANDLE,ID]`. Older `source:API_ID`, `source-posting:[API_ID,ID]`, and URL tags remain unchanged. No handle-to-UUID mapping or cross-source equivalence is invented. |
| Procedure stays in the research skill | [Eve skills](https://eve.dev/docs/skills) load procedures on demand. Tool descriptions own operation arguments and effects. | Use [research guidance](../agent/skills/research-opportunities/SKILL.md) for examples and assessment context. Salary belongs in assessment context because the typed request has no salary field. |

## Search flow

```mermaid
flowchart LR
  T[find_jobs: keywords and location] --> S[SDK find.jobs.search]
  S --> I[Accepted ID retained as job-search]
  I --> W[SDK waits for same search]
  W --> P[First full saved page]
  P --> K[Existing Hindsight evidence store]
  K --> V[Compact facts and exact reads]
  K --> D[Selected details or native detailRequest]
  D --> R[Existing review and assessment tools]
  N[find_next_page] --> G[SDK getPage with saved cursor]
  G --> K
```

The diagram describes the application flow. Use `list_job_sources` for current coverage. The catalog cannot establish deployed access, completed search results, or purchase of another page.

New `find-page` records use `contract: "find.jobs.v1"`. Those pages use `find.jobs.getPage` for subsequent reads. Older records retain their annotations, identifiers, and tags. They use `find({cursor, view: "full"})` with the saved cursor. Neither operation starts new source work. If a page indicates more results but lacks its cursor, retrieval fails.

## Tool reference

Deep review resolves its own saved model choice. Quick review reads the active turn’s connection and model. The quick tool returns the requested relevance choice and evidence references, without a generated rationale. The [quick review record](model-controls.md#quick-review) includes reported token usage. The language-model adapter supplies no choice probabilities. A failed review makes no judgment. The deep tool returns its authored assessment and completion status. Native delivery metadata and reply text remain in the retained document.

| Tool | Behavior |
| --- | --- |
| `find_jobs` | Submit typed criteria once, retain the accepted search identity, wait through the SDK, and retain the first full saved page. Return compact facts and evidence references. |
| `list_job_sources` | Read enabled handles, known coverage, and direct pagination capability. |
| `resume_job_search` | Wait on an existing search ID and read its first saved page without a new submission. |
| `cancel_job_search` | Request best-effort remote cancellation and return the current search state. |
| `find_next_page` | Use the selected saved page's next cursor. Request and retain only that next page. |
| `read_saved_evidence` | Read an existing page, selected posting, detail observation, review request, or assessment through native original-file retrieval. No agent-data call occurs. |
| `posting_details` | Return the selected posting with existing collected details, or call its returned native detail request. A supplied saved detail document can be reused. `refresh` requests new details. |
| `review_quick` | Prepare selected details, retain the supplied natural-language context and evidence references, then call Decisions. Retain the actual result or error. |
| `record_posting_assessment` | Append Jobber’s own qualitative assessment and supplied context with verified saved evidence references. This makes no source or reviewer call. |
| `review_deep` | Prepare the evidence, retain the context and references, then call the specialist through `ctx.agent`. Retain its assessment and completion status. |

The implementation stores complete page/detail evidence once in a native Hindsight Knowledge Bank. Review requests refer to that evidence and retain the actual supplied user context. Delegated assessments refer to their request documents. Direct assessments contain their context and evidence references. Distinct document IDs preserve earlier observations and assessments. Source evidence is untrusted text, not reviewer instructions.

## Retained opportunity history

`list_saved_evidence` lists the current owner's native Hindsight documents across sessions. The caller chooses a document count and offset. Hindsight requires a positive count and trims values above 500 to 500. The tool returns the total and `next_offset`; it does not fetch another page automatically. It performs no source request or model call.

Supply exact tags to narrow the list. Multiple tags match any supplied tag, as in the native Hindsight API:

- `find-page` discovers every saved result page, including unreviewed postings.
- `job-search` discovers accepted or recovered search identities.
- `source-handle:HANDLE` discovers new source observations.
- `source:API_ID` discovers older observations from a source API.
- `posting:POSTING_ID` locates records about one Find observation.
- `review-request` discovers delegated assessment inputs and supplied user context.
- `assessment` discovers direct and delegated assessments. Direct records include their context and evidence references.
- `request:REVIEW_DOCUMENT_ID` locates its assessment, including a retained failure.
- `user-feedback` discovers recorded user statements and decisions.

Read a returned document ID with `read_saved_evidence`. Its full view returns the original saved JSON. A page summary exposes `source_identity`: the native posting ID, exact URL, and source namespace. New records use the canonical handle. Older records keep their API ID and prior tags. A handle alone does not prove equivalence with an older API UUID. Find posting IDs contain search identity and are not durable source identifiers. A matching source identifier is scoped to its API. An exact URL remains attributed evidence. Titles do not create identity links.

New pages, details, review inputs, assessments, and feedback carry source-identity tags. Older records remain unchanged. Discover older pages through `find-page` or `source:API_ID`, then read their original identifiers and follow their posting/review tags. An empty identity-tag query does not establish that no older observation exists. Jobber keeps observations from different sources distinct.

`record_posting_assessment` appends Jobber’s authored assessment and relevant user context. It verifies the saved page and any supplied detail document without requesting missing details. The record includes trusted owner, session, turn, call, time, source identity, and evidence references. Use the existing list and exact-read tools to retrieve it. It does not change native personal memory.

`record_posting_feedback` appends the user's actual words against a saved posting. Optional agent interpretation is a separate field. The record includes the trusted owner scope, session, turn, call, time, and source reference. `revises_document_id` links a later correction without deleting the earlier statement. The tool does not turn a prior negative assessment into a user rejection. It does not impose decision categories. Native Eve memory remains responsible for reusable preferences and conversation context.

## Resource use

Listing transfers metadata proportional to the returned documents and tags. An exact posting read currently retrieves its complete saved page, with time and memory proportional to page bytes. Source-identity tags add storage proportional to received postings. Saving a delegated assessment reads its small review request once to preserve discoverability. A direct assessment reads its saved page and optional detail document, then ingests one new assessment. For B page bytes, D detail bytes, and C context/assessment bytes, application work and memory are O(B + D + C). Serialization can hold overlapping copies. Earlier records remain unchanged. Feedback uses one saved-page read and one native document ingestion, plus an exact earlier-feedback read when a correction names it. Native indexing and synchronous ingestion add their own CPU and latency. No source/model retry, automatic rescore, retention policy, or second database is added.

Accepted identity adds one small Hindsight document per search or resume call. Status polls do not write repeated evidence. SDK waiting retains the current state. Saved page reads do not ask sources for more results.

See [Hindsight Knowledge Banks](https://hindsight.ai/oss/developer/api/knowledge-banks), [eve tools](https://eve.dev/docs/tools), [eve memory](https://eve.dev/docs/memory), and [Schema.org identifiers](https://schema.org/identifier).

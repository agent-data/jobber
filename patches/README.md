# Maintained dependency patches

Jobber applies two patches during installation. The Eve 1.11.0 patch extends scheduling and MCP and fixes Linq formatting. The separate Linq CLI 2.8.0 patch connects the local listener to Jobber. See [licenses and acknowledgments](../NOTICE).

## Eve 1.11.0

Jobber pins official Eve 1.11.0. The source base is release commit [`4086132dfefa40f8dab5657af7ccd7f6f6015f8d`](https://github.com/vercel/eve/tree/4086132dfefa40f8dab5657af7ccd7f6f6015f8d). Three existing capabilities still require maintained source changes:

| Extension | Unchanged official 1.11 observation | Retained contract |
| --- | --- | --- |
| Custom scheduler ingress | Public `RouteHandlerArgs` lacks `experimental.schedules.deliver`. | An authenticated authored channel dispatches an authoritative persisted occurrence through Eve's current collection and creator validation. |
| [MCP continuation](MCP.md) | Actual authenticated HTTP discovery exposes four tools, without `agent_send` or delivery-selected reads. | Five native tools, owned fixed-session continuation, native delivery receipts and selected turn results. |
| [Linq structural whitespace](LINQ.md) | The bundled 0.5.1 adapter concatenates paragraphs and list items. | The existing narrow upstream formatting backport; no replacement sender or authentication change. |

## Linq CLI 2.8.0

The [listener patch](linq-cli/@linqapp+cli+2.8.0.patch) changes [Linq’s webhook listener](https://github.com/linq-team/linq-cli/blob/v2.8.0/src/commands/webhooks/listen.ts) in `dist/commands/webhooks/listen.js`. In managed mode, it checks parent ownership before registering, checks the selected line and events on creation and reconnect, sends the signing secret over private IPC and tracks the subscription lifecycle. [The manifest](linq-cli-2.8.0.json) identifies the patch and installed file. Recheck both when updating the CLI. See [Linq setup](../docs/linq.md).

## Attribution

Keep the [Eve license](licenses/eve/LICENSE), [Eve notices](licenses/eve/NOTICE), [Linq adapter license](licenses/linq-adapter/LICENSE) and [Linq CLI license](licenses/linq-cli/LICENSE) with the diffs. The source checkout distributes patches. npm supplies the packages. Each changed path in the Eve and Linq adapter diffs carries a modification notice in its first [hunk header](https://git-scm.com/docs/diff-format#_generating_patch_text_with_p). The listener patch marks the modified file directly. Preserve these notices when regenerating patches and review [Apache 2.0 section 4](https://www.apache.org/licenses/LICENSE-2.0#redistribution) before redistributing modified packages.

## Scheduler contract

`RouteHandlerArgs.experimental.schedules.deliver(delivery, { providerKind, verifyDelivery, finalAttempt? })` loads the current native collection and runtime. The route authenticates transport and supplies trusted provider metadata. Its verifier compares the complete delivery identity with authoritative storage. Eve then revalidates the saved creator and owns callback/session execution.

The promise awaits callback dispatch, callback `waitUntil` work and `occurrence.dispatched`. It does not establish that a started agent session finished. Application mismatch, missing collection/provider-kind mismatch, malformed framework payload and authoritative identity rejection return `rejected`; transient failures propagate. Permanent failure awaits `occurrence.failed` when a collection was loaded. Event-handler failure propagates.

`finalAttempt` comes from provider metadata, outside the model-authored payload. On an ordinary final error it awaits the existing failure event before rethrowing for provider settlement. Omitting it preserves ordinary retry behavior. This is an in-attempt notification, not post-commit durability or a separate event retry budget. Process loss and failures before collection loading can prevent the event.

The [released native consumer](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/packages/eve/src/internal/nitro/routes/schedule-collection-consumer.ts) establishes loading, parsing and final-attempt ordering. The [native dispatcher](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/packages/eve/src/schedules/runtime/dispatch-occurrence.ts) retains creator revalidation and callback execution. The 1.11 rebase uses its resolved agent graph instead of the removed compiled manifest. This adapter pattern reuses the native execution owner; it introduces no scheduler, session format or new recovery policy. See the [pg-boss provider contract](../scheduling/README.md) for attempt mapping and persistence.

## Source and generated package

`eve-1.11.0-source.patch` is authored source. `linq-0.5.1-source.patch` is compiled by the adapter's native TypeScript build before Eve vendors it. `distribution/eve+1.11.0.patch` is generated from native output against the official registry package. Do not hand-edit emitted JavaScript.

The native Eve build uses Node 26.14.0, upstream-pinned pnpm 12.28.0, TypeScript 7.0.2 and the unchanged release lock. Run the targeted `pnpm build:eve --env-mode=loose` with the release prerequisites. Retain the unchanged build, apply the source changes and native adapter output, then rebuild in the same source directory. Eve's [native build](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/packages/eve/scripts/build.mjs), [package staging](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/scripts/stage-package.mjs), and [vendor fingerprinting](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/packages/eve/scripts/vendor-compiled/_shared.mjs) own compilation and cache invalidation. Matching source paths avoid unrelated vendor-stamp changes between the two local builds.

All 3,376 official files were compared. The unchanged native baseline differs only in package/staging metadata and the vendor stamp. The final maintained runtime delta is eleven changed/new files, including the generated shared-import change in the unchanged native schedule consumer. Their hashes are in `eve-1.11.0.json`. The distribution includes native vendor-stamp metadata; it does not include local package staging markers or packed tarballs. Every selected runtime byte must equal the native build after official-package patch replay.

## Normal installation

Run `npm ci` at the repository root. The [postinstall hook](https://docs.npmjs.com/cli/v11/using-npm/scripts/#npm-ci) runs `npm run apply-patches`. It applies the [Eve distribution patch](distribution/eve+1.11.0.patch) with [patch-package](https://github.com/ds300/patch-package/tree/422c539663e7767ef0822da12955737af7dcef6d#readme), checks the [Eve manifest](eve-1.11.0.json), then applies and checks the separate Linq CLI patch. Each check compares the exact package version, patch hash and installed output hashes. A mismatch fails installation.

`npm ci --ignore-scripts` skips the hook. Run `npm run apply-patches --ignore-scripts` explicitly afterward. Build, start, info and dev recheck Eve. Managed listener startup rechecks the CLI. The verifiers read only the selected files. Their work grows with total bytes checked and their temporary storage with the largest file.

The [minimal registry consumer](../tests/eve-install/README.md) isolates the Eve patch. The [full Jobber installation](../docs/find-jobs.md#published-sdk-installation) uses its own application lock and the published SDK.

## Demonstrated upgrade behavior and limits

Patch replay restored public scheduler types, actual MCP tool discovery/schema, and actual bundled Linq rendering. Normal minimal-consumer `npm ci` applies and verifies the patch. [Model configuration](../docs/model-controls.md) explains the replacement for Eve's removed private build manifest.

The [real PostgreSQL timing fixture](../tests/pgboss-controls/README.md) demonstrated public creation/readback, timing edits preserving payload/creator, interrupted-transaction rollback, automatic code callback, and deletion across a full Eve/PostgreSQL restart. The [public notification fixture](../tests/notifications/README.md) retained an original and pending native queue job, then read the unchanged original after both processes restarted. No sender or model ran. This does not qualify native MCP conversation projections, live Linq receipt/follow-up, model execution, or historical session replay across the release. Existing recovery defaults and persisted application schemas are unchanged.

For a later upgrade, repeat source rebase, matched native builds, complete package comparison, normal installation and public persistence qualification. Remove an extension only after the official replacement demonstrates its behavior.

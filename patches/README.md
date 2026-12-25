# Maintained dependency patches

Jobber maintains two patches for separate installations. The Eve 1.27.0 patch extends scheduling and MCP and fixes Linq formatting. The optional Linq CLI 2.8.0 patch connects the local listener to Jobber. See [licenses and acknowledgments](../NOTICE).

## Eve 1.27.0

Jobber pins official Eve 1.27.0. The source base is release commit [`bd0675e1ea9dce68eddf63a6c2763963d7da9b9c`](https://github.com/vercel/eve/tree/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c). Jobber uses the [release catalog](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/pnpm-workspace.yaml#L57-L84) versions of AI SDK (7.1.4), OpenAI (4.0.133) and provider utilities (5.0.91). Keep the application and fixture locks aligned. Three capabilities still require source changes.

| Extension | Unchanged official 1.27 observation | Retained contract |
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

The [released native consumer](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/internal/nitro/routes/schedule-collection-consumer.ts) establishes loading, parsing and final-attempt ordering. The [native dispatcher](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/schedules/runtime/dispatch-occurrence.ts) retains creator revalidation and callback execution. Jobber’s Nitro route resolves the current request’s runtime, compiled artifacts and agent on demand. It passes the channels and artifact source to the native dispatcher. The standalone experimental `createChannelHandler` lacks this host and rejects schedule delivery. See the [pg-boss provider contract](../scheduling/README.md) for attempts and persistence.

## Source and generated package

Use [Eve’s release toolchain](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/package.json) with Node 26.14.0, pnpm 12.29.0, TypeScript 7.1.2 and the unmodified lock. Work in a private checkout and pnpm store. Never change a shared dependency.

1. Run `pnpm --filter 'eve...' --filter eve-monorepo install --frozen-lockfile`. Run `pnpm build:eve --env-mode=loose --force` and retain the unpacked `packages/eve/.package/eve.tgz`. Compare it with the official npm package. Eve’s [build](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/scripts/build.mjs#L65-L101) and [staging](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/scripts/stage-package.mjs) own compilation and packaging.
2. Apply [the source patch](eve-1.27.0-source.patch) at the release root. Install the [compiled adapter](LINQ.md#native-build-and-package-ownership) in that isolated tree. Repeat the same build with [forced execution](https://turborepo.dev/docs/reference/run#--force).
3. Generate the [distribution patch](distribution/eve+1.27.0.patch) against the official package from the native outputs. Use [`git diff --text`](https://git-scm.com/docs/git-diff#Documentation/git-diff.txt---text) because `channel-route.js` contains a NUL. A binary summary can look like a successful patch while leaving the file unchanged. Preserve modification notices, regenerate the [manifest](eve-1.27.0.json) and verify the installed bytes. Never hand-edit emitted JavaScript.

Of 3,493 official files, all `dist/src` files matched the unmodified build. Vendor chunk names and import order can vary. The maintained delta includes the ten changed or added `dist/src` outputs and the Linq bundle. Both chunks imported by the new bundle matched the registry. Package metadata, build markers and unrelated vendor differences stay outside the patch.

## Normal installation

Run `npm ci` at the repository root. The [postinstall hook](https://docs.npmjs.com/cli/v11/using-npm/scripts/#npm-ci) runs `npm run apply-patches`. It applies the [Eve distribution patch](distribution/eve+1.27.0.patch) with [patch-package 8.0.1](https://github.com/ds300/patch-package/blob/35bbf13199fef609cf7949d64dacdc90d30a8c19/README.md#applying-patches) and checks the [Eve manifest](eve-1.27.0.json). A version, patch hash or installed output mismatch fails installation. [Eve’s native channel](https://eve.dev/docs/channels/linq/reference#other-hosts) still uses the base Linq SDK for signed webhooks.

`npm ci --ignore-scripts` skips the hook. Run `npm run apply-patches --ignore-scripts` explicitly afterward. Build, start, info and dev recheck Eve. [Optional preparation](../optional/README.md#how-preparation-works) applies and verifies the listener patch in its own project before activating that copy. Check it with `node scripts/check-linq-patch.mjs`. Each managed listener [launches](https://nodejs.org/api/child_process.html#child_processspawncommand-args-options) the exact verified executable even if setup switches the active copy. Verification failure leaves the listener stopped and reports a setup command. Existing manual forwarding and outbound chat selection remain independent.

In an isolated checkout and home, prepare the CLI with `npm run --silent setup -- --json --software-only --feature linq-listener --install` after download approval. Run `node --test tests/optional-linq-listener.mjs` with local process inspection available. These [separate checks](https://nodejs.org/api/test.html#running-tests-from-the-command-line) use no Linq account. They exercise the [private IPC](https://nodejs.org/api/child_process.html#optionsstdio) guard, cancellation, ownership and separate line receipts before registration. Base tests require no CLI.

The [minimal registry consumer](../tests/eve-install/README.md) isolates the Eve patch. The [full Jobber installation](../docs/find-jobs.md#published-sdk-installation) uses its own application lock and the published SDK.

## Demonstrated upgrade behavior and limits

[Scheduler controls](../tests/pgboss-controls/README.md) exercised timing changes, interrupted-transaction rollback, automatic callbacks and deletion across restart. [Delivery checks](../tests/pgboss-delivery/README.md) exercised retries and creator denial. [Notification checks](../tests/notifications/README.md) read back both blocked and queued originals across a PostgreSQL and Eve restart with the worker stopped. [MCP checks](MCP.md#validation-boundary) covered discovery and cancelled turns. [Linq checks](LINQ.md) covered local formatting and listener startup guards. Live replies, model execution and receipt on a phone require separate checks.

Review [stored state before upgrading](../docs/storage.md#upgrading-eve). The [default harness](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/CHANGELOG.md#L24-L46) no longer sets a turn step limit. Steering can move eligible work into the background. Model-facing tool outputs have a default 48,000-byte UTF-8 budget. A new instruction can leave earlier work running, and long turns can cost more. The [build report](../docs/model-controls.md#eve-127-build-inspection) establishes neither model execution nor cost.

For a later upgrade, repeat the matched builds, installation and public persistence checks. Remove an extension when its official replacement demonstrates the retained behavior.

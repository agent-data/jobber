# Native Linq structural whitespace

Eve 1.11.0 still bundles Linq adapter 0.5.1 with Chat SDK 4.45.0. The unchanged official package failed the actual native renderer check: paragraphs and list items were concatenated, and emphasis positions moved. Jobber retains the narrow formatting backport from the adapter maintainer's [PR 38](https://github.com/linq-team/linq-chat-sdk/pull/38). No sender or authentication behavior changes.

`linq-0.5.1-source.patch` changes only `packages/adapter-linq/src/text-decorations.ts` in [adapter source c617693](https://github.com/linq-team/linq-chat-sdk/tree/c617693d1f2997f8760116feff1a6885e6e65a44). The result matches the [upstream corrected source](https://github.com/linq-team/linq-chat-sdk/blob/ee91fca/packages/adapter-linq/src/text-decorations.ts), SHA-256 `f646222525924a73b59cedbb5064688fc4ac001e882904c300fbf2b69024d336`. The full 0.6.0 release also changes custom-webhook rejection semantics; that unrelated upgrade remains excluded.

## Native build and package ownership

Compile unchanged and patched adapter source with its native `tsc --project tsconfig.json`, TypeScript 5.9.3 and unchanged compiler configuration. The [adapter package](https://github.com/linq-team/linq-chat-sdk/blob/c617693d1f2997f8760116feff1a6885e6e65a44/packages/adapter-linq/package.json) and [TypeScript project contract](https://www.typescriptlang.org/docs/handbook/compiler-options.html) own output generation. The retained dependency inputs are Chat SDK 4.45.0, Linq SDK 0.47.1, standardwebhooks 1.1.1 and Node types 26.6.6. All 44 unchanged outputs matched official 0.5.1 bytes; after the source patch, exactly four `text-decorations.*` outputs changed.

In the isolated Eve source installation, resolve the adapter dependency directory and confirm it belongs to that installation before replacing its `dist/` with the complete native compiler output. Do not mutate shared dependencies. Apply `eve-1.11.0-source.patch` and run the [matched Eve native build](README.md#source-and-generated-package). Its vendor rule adds the renderer output to the existing `fingerprintFiles` mechanism, so a same-version corrected input invalidates the cache. This follows the [released native vendor contract](https://github.com/vercel/eve/blob/4086132dfefa40f8dab5657af7ccd7f6f6015f8d/packages/eve/scripts/vendor-compiled/_shared.mjs).

The generated Linq changes are the adapter bundle, renderer declaration and vendor stamp. The stamp includes machine-specific native build metadata; it is provenance, not a runtime credential or new dependency version. The complete eleven-file maintained delta is checked against matched native builds and official package replay. Never edit generated JavaScript or install a second top-level adapter to replace Eve's bundled copy.

## Observed behavior and limits

`tests/linq-formatting.test.mjs` calls the actual adapter bundled by Eve with authored text. It changed from failing on official 1.11 to passing on the generated patch, preserving paragraph/list boundaries and emphasis ranges. Normal Jobber typecheck/build and public Linq route discovery also pass. These checks use no Linq credential, webhook response or provider receipt.

The renderer walks the input tree and constructs output text/decorations; work and output storage scale with the text/tree size. It adds no network operation, transcript scan or separate transport. Real phone appearance, provider receipt, ordinary conversation and follow-up qualification remain separate.

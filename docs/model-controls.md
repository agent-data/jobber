# Choose Jobber’s model

Use [guided setup](../README.md#get-started) to choose a connection and model. Sign in or list available models when prompted. You can also enter an exact model ID. Jobber uses the main choice for conversation, scheduled work and both reviews by default. Review the separate [memory model](managed-memory.md) before starting.

Use the [installed command or its full path](terminal.md#return-from-any-folder) from any folder. The [npm commands](https://docs.npmjs.com/cli/v11/configuring-npm/folders/#more-information) below require the selected checkout, Node 24+, npm and the same `JOBBER_HOME`.

For automation, follow [JSON review, preparation, and startup](../skills/jobber-setup/references/local-setup.md#create-personal-configuration). Without `--json`, `npm run setup -- --provider "$PROVIDER" --model "$MODEL_ID"` only saves configuration. It does not complete the guided installation.

Enter the number for your first provider. A blank answer keeps the question open. Use the arrow keys to change a saved choice. Type to search in a long list. [Gateway](https://vercel.com/docs/ai-gateway/models-and-providers#dynamic-model-discovery) shows base input and output prices in US dollars per million tokens. Rates can vary by provider and context length. Gateway and [Anthropic](https://platform.claude.com/docs/en/api/models/list) show reported capabilities when available. Missing labels leave support unknown. Select **Back to providers** to change the connection. Escape cancels the draft.

An initial choice uses eve’s `provider-default` reasoning unless you open **Change settings** and choose **Reasoning and model options**. Repeating the same provider and ID preserves saved reasoning, speed and context unless you supply replacements. Changing the pair starts with the provider’s defaults. Keep keys in the user’s private terminal.

## Connect an eligible ChatGPT plan

Choose **ChatGPT** in the picker. Select **Sign in to ChatGPT privately and list account models**, or use these commands in your own terminal on the computer that will run Jobber.

```sh
jobber models login
jobber models list --provider chatgpt
```

From the checkout, the equivalents are `npm run models -- login` and `npm run models -- list --provider chatgpt`.

Keep login links and codes private. Use the same OS account and login session when you start Jobber. [Eve’s local login](https://eve.dev/docs/reference/typescript-api#chatgpt-subscription-models) uses Codex if it is on your PATH. If Codex fails, repair its ChatGPT login. You can also use Jobber without installing Codex.

With no Codex, Eve opens your browser. Over SSH or when port 1455 is busy, follow the device-code prompt. Enable device authorization in ChatGPT settings if needed. Eve needs an unlocked login Keychain on macOS. On Linux, check `/usr/bin/secret-tool`, session D-Bus and an unlocked Secret Service keyring. Retry the login after fixing access.

A completed sign-in remains if you cancel model selection. Listing models can renew the login. Run the list again after an interruption. A passive setup review leaves the credential store alone. [ChatGPT and OpenAI API billing are separate](https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform). Hindsight has its own authorization. Verify a reply, both reviews and background use separately.

## Change a selection

Run `npm run models -- pick` from the application directory. Choose main or deep review, then the provider, model, and reasoning. The picker highlights the current choice. Escape or Ctrl+C cancels without saving.

The saved choice is shared across Jobber. Running turns keep their selected model. Subsequent turns in existing and new conversations, and future scheduled turns, use the saved choice. Deep review follows main unless you select an explicit override. Quick review shares the active main selection by default. Main changes preserve Hindsight and explicit review overrides. For an independent quick choice, set `models.quick` in the private JSON to a complete selection with `provider`, `model` and `reasoning`. Remove the setting to follow main again. A previous model-only value may have been packaged automatically. It remains saved, with `effective.quick` null and `quickIssue` explaining how to confirm it. An explicit legacy `JOBBER_QUICK_MODEL` takes precedence as a direct OpenAI override. Remove the assignment to return control to the file. A blank override makes only quick review unavailable. Setup and build warn, and model controls and status return `quickIssue`. The shared writer prepares that report before publishing any change.

Jobber resolves the override from the shell first, then the private home `.env`. [Eve 1.27 start](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/cli/run.ts#L246-L257) and dev can load project files later. [Node skips undefined environment values](https://nodejs.org/api/child_process.html#child_processspawncommand-args-options). Jobber passes an explicit presence flag and pins the base URL for each supplied direct key because [Eve protects inherited keys](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/internal/development-environment.ts#L93-L117). Keep custom direct endpoints and keys together in one source. Project files cannot add a legacy quick selection. CLI reports describe the invoking environment. Restart after changing an environment setting.

If a conversation cannot respond, use the terminal. Set `PROVIDER` to `chatgpt`, `openai`, `anthropic` or `gateway`. Choose your own search text, model ID and reasoning effort.

```sh
npm run models -- show
npm run models -- list --provider "$PROVIDER" --search "$SEARCH_TEXT"
npm run models -- set --role main --provider "$PROVIDER" --model "$MODEL_ID" --reasoning "$EFFORT"
npm run models -- set --role deep --follow-main
```

In a Jobber conversation, ask for saved choices, a provider search, a refreshed list, or a change with the connection, exact model ID and reasoning. Jobber's `model_settings` tool uses the same operation. The reply making the change still uses the current turn's model.

A result reports `saved` or `unchanged`, shared scope, and subsequent-turn timing. It describes configuration. Native model events and provider results establish execution. No inference call is made to test a selection.

## Provider discovery and exact IDs

**Enter exact model ID** skips the provider lookup. To browse, choose **List models** or **List account models** for ChatGPT. Type to filter the results locally or choose **Refresh** to contact the service again. ChatGPT preserves the order Eve returns and can renew your login. OpenAI and Anthropic use the configured API key. The setup wizard asks for a missing key privately when you request the list or prepare the selected connection.

[Discovery](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/models/auth/available-models.ts#L8-L34) needs credentials. [Creating the model](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/models/auth/transport.ts#L19-L30) defers authentication to the request. For a custom [OpenAI](https://ai-sdk.dev/providers/ai-sdk-providers/openai#provider-instance) or [Anthropic](https://ai-sdk.dev/providers/ai-sdk-providers/anthropic#provider-instance) base URL, use exact entry. Jobber skips the public list before reading its key and [rejects redirects](https://developer.mozilla.org/en-US/docs/Web/API/Response/redirected#disallowing_redirects). The installed SDKs accept one trailing slash and Anthropic also normalizes its bare public origin to `/v1`. [Managed memory](managed-memory.md) reuses a direct key only when both the SDK and generator target the public API. Gateway discovery reads its public catalog. Gateway’s menu shows [synchronous language models](https://vercel.com/docs/ai-gateway/models-and-providers#filtering-models-by-type). A [Gateway key](https://vercel.com/docs/ai-gateway/authentication#set-up-an-api-key) is required for ordinary Jobber usage. The current model remains visible even when the list omits it.

A discovery failure shows its cause and leaves exact-ID entry available. A failed refresh identifies the retained list. Listing a model does not establish credentials, account eligibility, or a successful Jobber turn. Check that the model supports the selected API, tool use and structured output for quick review. OpenAI's list supplies identifiers, not reasoning or context capabilities. Where a provider supplies effort metadata, the picker labels it separately from Eve's portable settings.

Public `openai` and `anthropic` connections use Eve’s direct helpers. `gateway` accepts a creator/model ID. Other direct providers can require an installed [language model SDK](https://eve.dev/docs/agent-config#set-the-model), a matching adapter and their own credentials.

Keep any speed suffix in the exact model ID. For ChatGPT, [Eve trims the ID](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/shared/chatgpt-model.ts#L17-L26) and [treats `-fast` as a priority request](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/models/openai/chatgpt/model.ts#L12-L65). For Gateway, the picker offers **Fast** when [priority pricing is listed](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/setup/boxes/model-capabilities.ts) or you already saved a speed. In a JSON setup review, `--speed`, `--reasoning` and `--context-window` apply to the saved main model unless you supply a new provider and ID together. For Gateway, `--speed standard` [removes the priority request](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/source-change/apply-agent-model-settings.ts#L57-L68). Fast requests [priority service](https://vercel.com/docs/ai-gateway/models-and-providers/service-tiers) for the same model, including quick review. It can cost more and the provider can still use its default tier.

Routine changes among installed, configured providers need no rebuild or restart after the initial dynamic-model build. Changed process credentials require a restart. A new provider dependency has its own installation and build lifecycle.

## Check a model or repair a blocked choice

Run `npm run --silent setup -- --json` to review proposed choices or `npm run status` for saved settings, even while stopped. Read `modelReadiness` for this checkout. A running process can still use an older build or environment. The check sends no prompt. Account authorization and actual inference remain unverified even when the services are ready.

| Result | What to do |
| --- | --- |
| `pending-build` or `unverified` | Finish the first build or follow the reported recovery step and check again. |
| `resolved` | Eve has a context window for this choice. Check the source, either the catalog or your explicit limit. |
| `unknown-capacity` | Eve keeps the provider connection. The window is unknown, so long conversations can reach a provider limit before [compaction](https://eve.dev/docs/agent-config#compaction). |
| `blocked` | Fix the named role using its `next` instruction. A blocked main model prevents conversations and scheduled turns from reaching either review. |
| `adapter-constructed` | Jobber could create the [quick review](#quick-review) adapter. Verify structured output separately. |

If the catalog is missing, restore access to `ai-gateway.vercel.sh`. If it has a date but lacks your model, check the exact language model ID. Refreshing the picker leaves the build catalog unchanged. When ready to interrupt background work, run `npm run stop`, then `npm run build`. Check status again before restarting with `npm run start`. Startup can resume scheduled work and deliveries.

For a proposed model, repeat the same setup review with another ID or add `--context-window` with the provider-verified token count. After saving, you can also choose a compatible model with `npm run models -- pick`. To keep an unlisted model, use a limit **verified for that model by the provider or server**. Set the variables below to the same provider and ID and the verified token count. Use `main` for a deep review that follows main. Use `deep` only for an independent override.

```sh
npm run models -- set --role main --provider "$PROVIDER" --model "$MODEL_ID" --context-window "$TOKENS"
npm run status
```

Check for `windowSource` of `explicit`. Eve skips catalog lookup for this choice, including the output limit. Keeping the same model in the picker preserves that override.

## Custom OpenAI connections

Put `OPENAI_BASE_URL` and `OPENAI_API_KEY` together in the shell or Jobber’s private `.env`. Check the destination privately before approving it. Your endpoint must accept the [OpenAI Responses API](https://ai-sdk.dev/providers/ai-sdk-providers/openai#provider-instance). Select `openai` and enter the exact ID. The custom connection uses its own key. Eve’s development login cannot supply a missing key.

[Eve’s ChatGPT helper](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/models/openai/chatgpt/model.ts) also reads the SDK base and its [transport rewrites specific paths](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/models/openai/chatgpt/transport.ts#L71-L77). A shared custom base can misdirect a plan request. Jobber passes the custom pair to a separate SDK instance and pins the ordinary SDK base to the public API. The launch environment protects absent inputs too, since [Node skips undefined values](https://nodejs.org/api/child_process.html#child_processspawncommand-args-options) and [Eve can load project files later](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/internal/development-environment.ts#L93-L117). Treat the processes running Eve as trusted. They receive the private launch settings. Managed memory resolves its own settings separately.

## How a turn keeps its connection

On a root [turn.started hook](https://eve.dev/docs/guides/hooks#execution-order), Jobber reads both selections from one saved configuration. The main resolver and quick tool read the same [session state](https://eve.dev/docs/concepts/state#reset-state-between-turns). They require matching turn IDs because an interrupted hook may leave older state behind. One bounded JSON value replaces the prior value each turn. Credentials and provider instances stay out of state. A model ID alone can look identical for direct and Gateway calls. Eve’s [declared specialist](https://eve.dev/docs/subagents#the-isolation-boundary) has independent hooks and state. Its own [turn memo](https://eve.dev/docs/guides/dynamic-capabilities#memo-rules) resolves the latest eligible deep choice, even if the parent is still on its previous choice.

An isolated [Eve client](https://eve.dev/docs/guides/client) check changes one direct selection to the Gateway route for the same model at `model.requested`. The active main and quick selections stayed direct and the next turn used Gateway. Both turns [cancelled before inference](https://eve.dev/docs/guides/hooks) with no `model.started`. This establishes selection timing only. Owner testing must still correlate real provider results, reviews and scheduled turns.

To repeat, build once or point `JOBBER_TEST_MODEL_METADATA` to a real Eve 1.27 `compile/model-metadata.json` file. The offline constructor tests use this observed version-specific artifact for direct and Gateway IDs. Runtime policy never reads it. Run `node --test tests/model-controls.test.mjs tests/model-settings.test.mjs tests/local-configuration.test.mjs`. With a private scratch directory in `PROBE_DIRECTORY`, `node --test tests/turn-models.mjs` starts a temporary loopback server with schedules and memory disabled. It checks the listener stops after the two cancelled deliveries.

## Quick review

Each posting gets its own structured generation. Jobber records the turn’s selection in `review-request.configured_at_request`, including the provider, model ID and requested effort, alongside the supplied user context and evidence references. An ambiguous legacy choice must be resolved first. Older records stay unchanged.

- Direct OpenAI and Anthropic use [Eve’s normal credentials](https://eve.dev/docs/agent-config#set-the-model). Direct OpenAI sets [`store: false`](https://ai-sdk.dev/providers/ai-sdk-providers/openai#responses-models) to opt out of [default Responses application state](https://developers.openai.com/api/docs/guides/your-data#v1responses). Provider abuse monitoring and caching can still apply. ChatGPT retains [Eve’s local subscription connection](https://eve.dev/docs/reference/typescript-api#chatgpt-subscription-models). Its structured output support requires separate verification.
- With `npm run start`, the SDK resolves the selected Gateway language model using [standard Gateway authentication](https://vercel.com/docs/ai-gateway/authentication-and-byok#authentication-methods). A [custom default provider](https://ai-sdk.dev/docs/ai-sdk-core/provider-management#global-provider-configuration) or [Eve 1.27 development login](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/models/auth/transport.ts#L32-L80) can select another account or team. Where those mechanisms replace standard Gateway routing, quick review reports unavailable. Eve exposes no public language-model factory for that broker.

[Eve Decisions](https://eve.dev/docs/guides/decide#decide-inside-a-tool) receives an explicit instance of [Vercel’s language-model adapter](https://github.com/vercel/ai/pull/20858). A string can select a dedicated decision endpoint, and omitting the model selects Eve’s default decider. The experimental adapter in `@ai-sdk/provider-utils@5.0.91` (`src/decision-language-model.ts`) requests `none` when Eve omits effort. [AI SDK 7.1.4 middleware](https://ai-sdk.dev/docs/ai-sdk-core/middleware#implementing-language-model-middleware) restores the requested effort, including `provider-default`. The provider can map that effort differently. This can affect cost.

A successful assessment keeps the validated relevance choice and [reported token counts](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/ai/decide.ts#L16-L37). The adapter omits choice probabilities. Invalid or incomplete output leaves the review unavailable. [Transient failures](https://ai-sdk.dev/docs/ai-sdk-core/decisions#errors-and-cancellation) allow up to two SDK retries. Jobber adds none. Cancellation can leave the request alone.

Other failures retain a linked failed assessment, including the failure stage and available provider diagnostics. Treat saved messages and response bodies as private. The tool reports a safe explanation and document ID. [Eve inspects nested causes](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/instrumentation/tracing/eve/logging-telemetry-sink.ts#L48-L100), so the outward error excludes the raw SDK exception. A [status on an SDK error](https://ai-sdk.dev/docs/reference/ai-sdk-errors/ai-api-call-error) alone cannot establish an HTTP exchange.

Run `node --test tests/quick-review.test.mjs` with the build catalog to check routing, storage options, refusals, missing credentials and cancellation offline. A successful review, persisted outcome, actual inference effort and billing need a live check on the chosen route.

## Implementation contracts

[Eve’s model editor](https://eve.dev/docs/reference/cli#eve-set-model) changes source and cannot edit Jobber’s dynamic selection. Until standalone public operations are available, Jobber resolves [Eve’s sign-in](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/setup/flows/chatgpt-auth.ts#L50-L157) and [account listing](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/models/auth/available-models.ts#L33-L57) from the installed package with [Node module resolution](https://nodejs.org/api/esm.html#importmetaresolvespecifier). Recheck both on every upgrade under [Eve’s stability policy](https://eve.dev/docs/reference/typescript-api#stability-policy).

[Eve releases event-loop references to Codex and its streams](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/models/openai/chatgpt/codex-app-server.ts). Without an active command, Node can exit with [code 13](https://nodejs.org/api/process.html#exit-codes) before Codex responds. The [Clack 1.9 progress indicator](https://bomb.sh/docs/clack/packages/prompts/#spinner) uses a [referenced timer](https://nodejs.org/api/timers.html#class-timeout). It keeps the terminal command active through account lookup, even with redirected output. The first Codex lookup lacks cancellation, so the CLI [waits for completion or cancellation](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Promise/race) and clears progress on exit. Verify redirected listing and interruption when updating Clack or Eve.

[Strict CLI parsing](https://nodejs.org/api/util.html#utilparseargsconfig) rejects unrecognized flags. [Exclusive creation](https://nodejs.org/api/fs.html#file-system-flags) prevents a concurrent first setup from overwriting another choice. On rerun, the shared writer serializes changes and publishes complete JSON by [same-directory rename](https://nodejs.org/api/fs.html#fsrenamesyncoldpath-newpath). The picker uses [Clack’s current option](https://bomb.sh/docs/clack/packages/prompts/#autocomplete) and checks cancellation before writing. This follows [interactive CLI guidance](https://clig.dev/#interactivity) and the [saved-primary pattern](https://docs.openclaw.ai/cli/configure#model-section) while requiring an explicit initial choice.

The shared writer gives editors a [structured clone](https://nodejs.org/api/globals.html#structuredclonevalue-options) of the parsed settings so [nested edits](https://developer.mozilla.org/en-US/docs/Web/API/Window/structuredClone#return_value) such as a verified bot registration leave the comparison baseline intact. This costs one in-memory copy per update. The writer compares the entire saved and candidate configuration using [Node’s `isDeepStrictEqual`](https://nodejs.org/api/util.html#utilisdeepstrictequalval1-val2-options), available since Node 9 and supported by this application’s Node 24+ requirement. [JSON objects are unordered](https://www.rfc-editor.org/rfc/rfc8259#section-1), and [Node compares object properties without ordering them](https://nodejs.org/api/assert.html#comparison-details_1). Reordering keys therefore returns `unchanged` and preserves the configuration bytes. An explicit deep selection and follow-main remain different saved choices even when their effective models match. Comparison can visit the full configuration without serializing additional JSON copies. Reading and writing the file scale with its serialized size.

[Clack’s selection prompt](https://github.com/bombshell-dev/clack/blob/50c8ea04ac165df77a874af54ec8ff0cdc135453/packages/core/src/prompts/select.ts#L24-L46) highlights the first enabled row without a saved choice. The first row therefore repeats the question. The [editable review](https://design-system.service.gov.uk/patterns/check-answers/#let-users-go-back-and-change-their-answers) shows model roles, selected connections, access, costs and downloads before saving. It describes the [default heartbeat](../scheduling/DAILY-WAKE-UP.md) and [notification preferences](../scheduling/NOTIFICATION-POLICY.md) without exposing the file contents. Only live status can confirm the [saved schedule](https://eve.dev/docs/dynamic-schedules#update-and-control-schedules). The [terminal walkthrough](../tests/wizard-pty.py) checks selection, edits and cancellation through setup.

The picker uses [Clack 1.9 public prompts](https://bomb.sh/docs/clack/packages/prompts/) for search and cancellation. The command follows [interactive CLI guidance](https://clig.dev/#interactivity), with prompts on stderr and its JSON result on stdout. One model inventory is loaded per refresh and filtered locally; no request runs per keystroke. Download and parse cost is proportional to response bytes, sorting to model count × log(model count), and memory to response bytes plus normalized rows. OpenAI and Anthropic each require one request per page.

Discovery uses the [OpenAI list](https://developers.openai.com/api/reference/resources/models/methods/list), [Anthropic list with API version 2026-10-21](https://platform.claude.com/docs/en/api/models/list), and [Gateway discovery](https://vercel.com/docs/ai-gateway/models-and-providers#dynamic-model-discovery) contracts. The conversational control is an ordinary [Eve tool](https://eve.dev/docs/tools#define-a-tool). All controls call the shared settings operation; native [dynamic selection](https://eve.dev/docs/agent-config#choose-the-model-dynamically) owns execution.

## Eve 1.27 build inspection

After a successful native build, [`eve info --json`](https://eve.dev/docs/reference/cli#eve-info) inspects the current graph. Jobber saves that result and the source identity in its existing build receipt. In `nativeModels.built`, a null main model means there is no compiled default. The [public projection](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/cli/commands/info.ts) omits the deep model, so its mode remains `not-inspected`. A ready graph can still have a [missing catalog warning](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/compiler/build-manifest.ts#L951-L965).

[Jobber’s read-only check](../scripts/model-readiness.mjs) pairs the packaged diagnostic summary and codes with the model metadata [bundled into the server](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/internal/nitro/host/compiled-artifacts.ts#L129-L151). It reads `.output/.eve/compile/model-metadata.json` once per review. [Eve’s build loader](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/compiler/model-catalog.ts#L22-L143) can reuse its five-minute cache or keep older data after a failed refresh. Check `build.fetchedAt` and the actual role result after rebuilding.

Eve exposes no public offline check for [dynamic selections](https://eve.dev/docs/agent-config#choose-the-model-dynamically). Jobber calls the installed [metadata parser](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/internal/model-catalog-schemas.ts#L93-L95) and [live resolver](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/models/resolve-model.ts#L238-L408) with the same selections as the agent. On a missing window, [the live host](https://github.com/vercel/eve/blob/bd0675e1ea9dce68eddf63a6c2763963d7da9b9c/packages/eve/src/hosts/runtime/lower-agent-config.ts#L634-L681) keeps Jobber’s provider instances but rejects a Gateway string. Recheck these internal paths, the missing-window diagnostic and the packaged files on [every Eve upgrade](https://eve.dev/docs/reference/typescript-api#stability-policy). Quick review uses the same adapter constructor as the tool via [Node’s TypeScript support](https://nodejs.org/api/typescript.html#type-stripping).

For an isolated regression check, build a fresh checkout with Gateway access denied and no cached catalog. Set `JOBBER_TEST_MODEL_METADATA` to a real, populated Eve 1.27 metadata file from a separate build. Run `node --test tests/offline-models.mjs` to check the blocked override, unaffected roles and recovery without inference.

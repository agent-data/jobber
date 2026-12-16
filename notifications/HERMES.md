# Hermes direct delivery

This adapter targets the inspected Hermes **v1.0.0**, commit
`2e0157dd930767521e3f9ed1a7f61a7b59a0576d`. It sends finished Jobber text through an
explicit Hermes messaging route. It does not inject input into arbitrary Hermes
CLI/Desktop conversations. The host journey remains unqualified.

## Ownership and wire contract

The shared notification store owns the original and durable attempts. The existing
worker calls `openHermes`, records its boundary before possible send, and retains
native evidence after acceptance. Hermes owns its gateway, channel credentials,
chat/thread routing and optional native transcript mirror. There is no second
model, polling daemon, transcript writer or host installation in this adapter.

```mermaid
flowchart LR
  A[Retained Jobber original] --> B[Existing delivery worker]
  B --> C[Signed native webhook]
  C --> D[Hermes channel adapter]
  D -. reported success .-> B
  D -. best effort .-> E[Native conversation mirror]
```

Configure native `deliver_only: true`, `signature: generic`, `prompt: "{message}"`,
fixed `deliver` and `deliver_extra.chat_id`, plus a fixed thread when applicable.
Select `mirror_to_session: true` for follow-up context. The scalar `{message}`
renderer preserves the full text. The omitted-prompt and `__raw__` paths truncate.
Keep the route free of transformations, filters, skills, cron and coalescing so
it transports the authored message literally.
[Direct delivery](https://github.com/NousResearch/hermes-agent/blob/2e0157dd930767521e3f9ed1a7f61a7b59a0576d/website/docs/user-guide/messaging/webhooks.md#direct-delivery-mode),
[renderer](https://github.com/NousResearch/hermes-agent/blob/2e0157dd930767521e3f9ed1a7f61a7b59a0576d/gateway/platforms/webhook.py#L952-L977).

`hermesRequest` encodes one JSON `message` field. Generic V2 is hex HMAC-SHA256 of
`<unix-seconds>.<exact UTF-8 body>` in `X-Webhook-Signature-V2`, with the seconds in
`X-Webhook-Timestamp`. The native freshness window is ±300 seconds. `X-Request-ID`
is the stable original ID, separate from Jobber's attempt ID. A legitimate pending
retry keeps its original ID/text/time and signs with the current timestamp.
[Native verifier](https://github.com/NousResearch/hermes-agent/blob/2e0157dd930767521e3f9ed1a7f61a7b59a0576d/gateway/platforms/webhook.py#L884-L948),
[timestamp helper](https://github.com/NousResearch/hermes-agent/blob/2e0157dd930767521e3f9ed1a7f61a7b59a0576d/gateway/platforms/_shared.py#L29-L53),
[Node HMAC](https://nodejs.org/api/crypto.html#cryptocreatehmacalgorithm-key-options).

Jobber stores only `secretEnv`, the private variable name. The settings loader reads
its value from the selected `JOBBER_HOME/.env` or process environment and checks
presence before build. The worker checks presence before delivery registration.
The URL, platform, chat and optional thread form the retained recipient identity.
Changing the signing variable does not change that identity. The route configuration
must be inspected on Hermes: its response does not attest the resolved chat/thread.
Do not repoint a route while originals still belong to its previous conversation.
[Native destination selection](https://github.com/NousResearch/hermes-agent/blob/2e0157dd930767521e3f9ed1a7f61a7b59a0576d/gateway/platforms/webhook.py#L1040-L1098).

Native Node `fetch` receives the existing worker cancellation signal. It targets the
configured URL without redirecting to a different route. No additional timeout or
payload limit is introduced. Response bodies are consumed before settlement. Its
connection pool remains Node-owned.
[Node fetch](https://nodejs.org/api/globals.html#fetch),
[redirect behavior](https://developer.mozilla.org/en-US/docs/Web/API/Request/redirect).

## Receipts, failures and replay

Only HTTP 200 with `status: delivered` and matching route, platform and original ID
is accepted. The exact native JSON receipt is retained with the attempt. It reports
channel adapter success. It does not report a channel message ID, resolved chat/thread,
mirror outcome, rendered display or human reading. `mirror_to_session` is best effort
and writes a labelled user-role turn. It does not wake or steer a model.
[Handler](https://github.com/NousResearch/hermes-agent/blob/2e0157dd930767521e3f9ed1a7f61a7b59a0576d/gateway/platforms/webhook.py#L587-L609),
[mirror](https://github.com/NousResearch/hermes-agent/blob/2e0157dd930767521e3f9ed1a7f61a7b59a0576d/gateway/platforms/webhook.py#L1100-L1120).

The native process-local cache records the delivery ID **before** direct send and
retains it for an hour. A failed send can therefore produce `200 duplicate` on retry.
A restart loses that cache. Duplicate status is not successful custody. Jobber retains
uncertainty on a duplicate, 502, response loss, cancellation after send, malformed
response, wrong route mode or mismatched delivered receipt. `reconcile` reports the
missing native durable lookup and does not resend an uncertain original. Neither a
new ID nor waiting for cache expiry proves that an earlier send had no effect.
[Deduplication order](https://github.com/NousResearch/hermes-agent/blob/2e0157dd930767521e3f9ed1a7f61a7b59a0576d/gateway/platforms/webhook.py#L738-L753),
[cache](https://github.com/NousResearch/hermes-agent/blob/2e0157dd930767521e3f9ed1a7f61a7b59a0576d/gateway/platforms/webhook.py#L385-L394),
[AWS semantic equivalence for retries](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/).

Known failures before send leave the original pending for ordinary shared recovery:

- Native `connect` refusal or `getaddrinfo` failure before a connection exists.
- A cancelled signal observed before `fetch` starts.
- HTTP 503 with the exact native `Profile <selected profile> is not being served; retry this delivery`
  error, matching the URL's decoded `/p/<profile>/` prefix. The native helper answers before
  recording the delivery ID or dispatching. This temporary refusal leaves the original pending;
  ordinary recovery can try it again after the profile returns. Other 503 responses remain uncertain.
  [Pinned native helper](https://github.com/NousResearch/hermes-agent/blob/2e0157dd930767521e3f9ed1a7f61a7b59a0576d/gateway/platforms/webhook_ingress.py#L55-L79).
- Exact native pre-send JSON errors for body parsing/size, missing or invalid route
  authentication, unknown route, and rate limiting. Generic status codes alone are
  insufficient. A reverse proxy that rewrites responses requires separate qualification.

[Native pre-send checks](https://github.com/NousResearch/hermes-agent/blob/2e0157dd930767521e3f9ed1a7f61a7b59a0576d/gateway/platforms/webhook.py#L545-L574),
[rate and parse ordering](https://github.com/NousResearch/hermes-agent/blob/2e0157dd930767521e3f9ed1a7f61a7b59a0576d/gateway/platforms/webhook.py#L682-L713),
[Node connection errors](https://nodejs.org/api/errors.html#common-system-errors).

The shared store records failure name, message, code and unsent classification. Each
failed attempt also retains `nativeEvidence`: HTTP status and the complete response body
when read, or selected connection/body-read error fields (name, message, code, errno,
syscall, address, port and hostname). A parse failure retains its diagnostic with the body.
The evidence belongs to the actual attempt; a later reconciliation error does not replace it.
Do not rely on pg-boss job output for history: native failure settlement replaces that output
on retry. Requests, signing headers, secrets and runtime/socket objects are not serialized.
Routine logs keep the existing concise outcome. No new store or retention policy is introduced.
[Node error contract](https://github.com/nodejs/node/blob/v26.14.0/doc/api/errors.md#class-systemerror),
[pg-boss failure settlement](https://github.com/timgit/pg-boss/blob/1867b043fde7cf79c5cadd24a955e3478a391b89/src/plans.ts).

## Evidence and cost

Observed on Node 26.14.0: configuration preserves recipient identity and keeps the
secret value private; the generated HMAC matches the released native function; native
pure verification accepts the exact body and rejects changes, a wrong key and a
missing timestamp. Native scalar rendering preserves 5,800 characters of authored
text. A real closed loopback port produces `ECONNREFUSED`, classified as unsent.
A retained real original was read for envelope composition without changing its
stored destination or file. These are local supporting checks, not Hermes receipts.

A later local regression executed the unchanged pinned parked-profile helper through
native aiohttp: its exact 503 was pending/retryable, while aiohttp's generic 503 remained
uncertain. The helper returned no refusal for an unparked authored function input. This
is source-function evidence, not an installed gateway or successful channel delivery.
Actual pg-boss retries preserved the first connection/HTTP evidence after later uncertain
reconciliation replaced job output; native PostgreSQL18.7 restart/readback matched every
original and attempt event. Full profile-return delivery remains a host qualification check.

For B message bytes and K concurrent attempts, serialization/HMAC/template work is
O(B) CPU with overlapping O(KB) buffers. There is one POST plus Hermes channel sends;
platform splitting can add sends. Existing original/attempt storage is reused. For R response bytes, parsing and evidence serialization add O(R) work and overlapping buffers; retained failed-response evidence grows with the sum of those actual response bytes across attempts. Bodies are retained once per attempt, not copied into routine logs. No
model processes the text merely for transport. Channel cost, real delivery latency,
mirror/follow-up and restart/replay require a live host check.

Use [Hermes setup](../skills/jobber-setup/references/hermes-notifications.md) for the
interactive setup and verification steps.

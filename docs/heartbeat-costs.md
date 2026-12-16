# What does Jobber’s heartbeat cost?

The default [heartbeat](../skills/jobber-setup/references/daily-wake-up.md) runs every four hours on your local clock. That gives Jobber **six chances a day to check for work, or 180 planned starts in 30 days**. An opening posted just after a check can wait nearly four hours for the next one, plus any delay at the source. Even a quiet check can make several paid model calls.

Ask Jobber to change the interval if you want faster discovery or fewer checks. To stop new automatic starts, ask to pause the heartbeat and confirm the pause. Work already underway can still incur charges. Asking for fewer messages can leave every check running.

## Estimated main-model cost for 30 days

Standard text rates in USD, checked December 14, 2026. We measured hourly work on GPT-6.1 Sol only. Each row prices the same work at the indicated connection’s rates. The examples have no effect on [model selection](model-controls.md).

| Model and connection | Hourly | 2h | **4h** | 6h | 8h | 12h | 24h | 4h, ordinary input |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| GPT-6 Luna · OpenAI direct | $8.74 | $4.37 | **$2.19** | $1.46 | $1.09 | $0.73 | $0.36 | $6.90 |
| Claude Haiku 5.5 · Anthropic direct | $9.83 | $4.92 | **$2.46** | $1.64 | $1.23 | $0.82 | $0.41 | $8.48 |
| Gemini 3.1 Flash-Lite · Vercel AI Gateway | $20.18 | $10.09 | **$5.04** | $3.36 | $2.52 | $1.68 | $0.84 | $17.30 |
| GPT-6.1 Sol · OpenAI direct | $152.54 | $76.27 | **$38.14** | $25.42 | $19.07 | $12.71 | $6.36 | $137.97 |
| Claude Sonnet 5.5 · Anthropic direct | $152.54 | $76.27 | **$38.14** | $25.42 | $19.07 | $12.71 | $6.36 | $137.97 |

The first seven estimates use the observed cache mix. The last column charges ordinary rates for all input and keeps output unchanged. Some providers charge extra for cache writes, so costs can exceed that comparison.

**Quick and deep reviews cost extra** when billed separately, even if they use the main model. These estimates also exclude Hindsight memory, chats, other tasks, job data, tools, messaging, subscriptions, infrastructure, add-ons and taxes.

## Estimate your own cost

Use a representative week of quiet and busy days. Divide the main model’s heartbeat charges, including billed retries, by the number of wake-ups. Multiply by your planned starts. For example, at Sol rates, about $0.21187 per wake-up × 180 gives **$38.14**. Check again after a change. Longer gaps can increase work per check and reduce cache reuse.

When comparing models, check whether each can handle your search context, use tools and return structured review answers. Compare how well each respects your constraints and finds relevant openings for what you spend. A model that takes fewer calls can cost less overall.

## How to reproduce the comparison

Of the recorded input tokens, 82.16% were cache reads, 17.83% were cache writes and 0.01% were ordinary input. One call lacked a usage report. Its cost is unknown and excluded. The table groups calls by prompt size. Each column shows **tokens per wake-up**, averaged over all wake-ups and rounded to one decimal place.

| Input per request | Ordinary input | Cache reads | Cache writes | Output |
|---|---:|---:|---:|---:|
| Up to 100,000 tokens | 25.5 | 289,033.8 | 66,026.8 | 1,232.0 |
| Above 100,000 tokens | 0.6 | 20,557.5 | 1,167.5 | 55.0 |

1. Choose the price tier for each request using its entire input, including cached tokens. [Haiku’s higher rates](https://platform.claude.com/docs/en/about-claude/pricing#long-context-pricing) apply to the whole request above 100,000 tokens. All measured prompts were below OpenAI’s 272,000-token threshold.
2. [Eve’s input total](https://eve.dev/docs/agent-config#runtime-limits) includes reads and writes. Subtract both once to get ordinary input. Multiply each of the four token counts by its matching rate below, add the products and divide by one million.
3. Add the two rows’ costs per wake-up. Multiply by 720, 360, 180, 120, 90, 60 or 30 starts, respectively. Round only the final dollar amounts to cents.

| USD per million tokens | Ordinary input | Cache read | Cache write | Output |
|---|---:|---:|---:|---:|
| [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) | $0.10 | $0.01 | $0.125 | $0.50 |
| [Claude Haiku 5.5](https://platform.claude.com/docs/en/about-claude/pricing#model-pricing) up to 100k | $0.10 | $0.01 | $0.125 | $0.50 |
| Claude Haiku 5.5 above 100k | $0.50 | $0.05 | $0.625 | $2.50 |
| [Gemini 3.1 Flash-Lite via Gateway](https://vercel.com/ai-gateway/models/google/gemini-3.1-flash-lite#providers-and-pricing) | $0.25 | $0.03 | $0.25 | $1.50 |
| [GPT-6.1 Sol](https://developers.openai.com/api/docs/models/gpt-6.1-sol) | $2 | $0.10 | $2.50 | $10 |
| [Claude Sonnet 5.5](https://platform.claude.com/docs/en/about-claude/pricing#model-pricing) | $2 | $0.10 | $2.50 | $10 |

These prices assume [OpenAI’s 30-minute writes](https://developers.openai.com/api/docs/guides/prompt-caching) and [Anthropic’s five-minute writes](https://platform.claude.com/docs/en/build-with-claude/prompt-caching#pricing). For [Gemini implicit caching](https://ai.google.dev/gemini-api/docs/caching#implicit-caching), we priced writes as ordinary input and used [Gateway’s listed rates](https://vercel.com/docs/ai-gateway/pricing#ai-gateway-rates). Check current rates for your connection and plan before budgeting.

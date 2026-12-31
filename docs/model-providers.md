# Model providers

Search by name in [setup](model-controls.md#provider-discovery-and-exact-ids). You can use different providers for chat and [managed memory](managed-memory.md#choosing-a-connection). A dash means you need another connection for that role. ChatGPT needs a separate sign-in for each role.

**Chat** includes scheduled work and both reviews by default. Native uses the provider’s AI SDK client, including Eve’s direct helpers. OpenRouter uses a community adapter. A compatible connection uses a shared API format at the selected service. For example, xAI handles Grok requests for both roles with an xAI key.

**Memory** uses a named Hindsight client, a compatible endpoint or the LiteLLM library. Check [where requests go](provider-connections.md) before sharing credentials. A model available through a gateway or router can have different access terms from a direct account.

The IDs below are for [structured setup](../skills/jobber-setup/references/local-setup.md#create-personal-configuration). Use the chat ID for `--provider` and the memory ID for `--memory-provider`. Choose a model separately. Listing a connection here doesn’t verify your account or [model capabilities](model-controls.md#provider-discovery-and-exact-ids).

| Provider and access | Chat | Managed memory |
| --- | --- | --- |
| Alibaba Cloud Model Studio (API key) | Native `alibaba` | LiteLLM `alibaba` |
| Amazon Bedrock (API key) | Native `bedrock-key` | LiteLLM `bedrock-key` |
| Amazon Bedrock (AWS profile) | Native `bedrock` | LiteLLM `bedrock` |
| Amazon Bedrock Claude (API key) | Native `bedrock-anthropic-key` | — |
| Amazon Bedrock Claude (AWS profile) | Native `bedrock-anthropic` | — |
| Amazon Bedrock Mantle (API key) | Native `bedrock-mantle-key` | — |
| Amazon Bedrock Mantle (AWS profile) | Native `bedrock-mantle` | — |
| Amazon Bedrock Mantle Responses (API key) | Native `bedrock-mantle-responses-key` | — |
| Amazon Bedrock Mantle Responses (AWS profile) | Native `bedrock-mantle-responses` | — |
| Anthropic (API key) | Native `anthropic` | Named `anthropic` |
| Anthropic (Workload identity federation) | — | Named `anthropic-federation` |
| Atlas Cloud (API key) | Compatible `atlas` | Named `atlas` |
| Azure OpenAI (Deployment API key) | Native `azure` | Compatible `azure` |
| Azure OpenAI (Microsoft Entra via Azure CLI) | Native `azure-entra` | — |
| Baseten (API key) | Native `baseten` | LiteLLM `baseten` |
| Cerebras (API key) | Native `cerebras` | LiteLLM `cerebras` |
| ChatGPT (Sign in) | Native `chatgpt` | Named `chatgpt` |
| Claude Code (Existing sign-in) | — | Named `claude-code` |
| Claude Code (Setup token) | — | Named `claude-code-token` |
| Claude Platform on AWS (API key) | Native `anthropic-aws-key` | — |
| Claude Platform on AWS (AWS profile) | Native `anthropic-aws` | — |
| Cohere (API key) | Native `cohere` | LiteLLM `cohere` |
| Cursor (API key) | — | Named `cursor-key` |
| Cursor (Existing sign-in) | — | Named `cursor` |
| Custom server (OpenAI-compatible) (Server and optional API key) | Compatible `custom` | Compatible `custom` |
| DeepInfra (API key) | Native `deepinfra` | LiteLLM `deepinfra` |
| DeepSeek (API key) | Native `deepseek` | Named `deepseek` |
| Fireworks AI (API key) | Native `fireworks` | Named `fireworks` |
| GitHub Copilot (Existing sign-in) | — | Named `github-copilot` |
| GitHub Copilot (GitHub token) | — | Named `github-copilot-token` |
| GMI Cloud (API key) | Native `gmicloud` | Compatible `gmicloud` |
| Google Antigravity (Existing sign-in) | — | Named `antigravity` |
| Google Gemini (API key) | Native `google` | Named `gemini` |
| Google Vertex AI (Express API key) | Native `vertexai-key` | — |
| Google Vertex AI (Google Cloud credentials) | Native `vertexai` | Named `vertexai` |
| Google Vertex AI Claude (Google Cloud credentials) | Native `vertexai-anthropic` | — |
| Google Vertex AI MaaS (Google Cloud credentials) | Native `vertexai-maas` | — |
| Google Vertex AI xAI (Google Cloud credentials) | Native `vertexai-xai` | — |
| Groq (API key) | Native `groq` | Named `groq` |
| Hugging Face (Access token) | Native `huggingface` | LiteLLM `huggingface` |
| LiteLLM (Backend credentials) | — | LiteLLM `litellm` |
| LiteLLM Router (Router configuration) | — | LiteLLM `litellmrouter` |
| llama.cpp (built into Hindsight) (Local model file) | — | Named `llamacpp` |
| llama.cpp server (Local server and optional API key) | Compatible `llama-server` | Compatible `llama-server` |
| LM Studio (Local server and optional API key) | Compatible `lmstudio` | Named `lmstudio` |
| Meta (API key) | Native `meta` | Named `meta` |
| MiniMax (API key) | Native `minimax` | Named `minimax` |
| Mistral AI (API key) | Native `mistral` | LiteLLM `mistral` |
| Moonshot AI (API key) | Native `moonshotai` | LiteLLM `moonshotai` |
| Nous (Existing sign-in) | — | Named `nous` |
| Ollama (Local server and optional API key) | Compatible `ollama` | Named `ollama` |
| Ollama Cloud (API key) | Compatible `ollama-cloud` | Named `ollama-cloud` |
| Open Responses server (Endpoint URL and optional API key) | Compatible `open-responses` | — |
| OpenAI (API key) | Native `openai` | Named `openai` |
| OpenAI Codex (Existing sign-in) | — | Named `openai-codex` |
| OpenAI Responses (API key) | — | Named `openai-responses` |
| OpenCode Go (Plan API key) | — | Named `opencode-go` |
| OpenRouter (API key) | Community `openrouter` | Named `openrouter` |
| Perplexity (API key) | Native `perplexity` | — |
| Perplexity Orchestrator (API key) | — | Compatible `perplexity-orchestrator` |
| QuiverAI (API key) | Native `quiverai` | — |
| Requesty (API key) | Compatible `requesty` | Named `requesty` |
| Requesty EU (API key) | Compatible `requesty-eu` | Named `requesty-eu` |
| SubQ (API key) | Native `subquadratic` | Compatible `subquadratic` |
| SuperGrok (Existing sign-in) | — | Named `xai-oauth` |
| Tencent Cloud TokenHub (API key) | Native `tencent` | LiteLLM `tencent` |
| Together AI (API key) | Native `togetherai` | LiteLLM `togetherai` |
| Vercel AI Gateway (API key) | Gateway `gateway` | Compatible `gateway` |
| Volcano Engine (API key) | Compatible `volcano` | Named `volcano` |
| xAI Grok (API key) | Native `xai` | Compatible `xai` |
| Z.AI (API key) | Native `zai` | Named `zai-api` |

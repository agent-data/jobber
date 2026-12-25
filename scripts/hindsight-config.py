"""Report installed generation choices only. See docs/managed-memory.md."""

import json

from hindsight_api import HindsightConfig, __version__
from hindsight_api.config import PROVIDER_DEFAULT_MODELS
from hindsight_api.provider_auth import is_custom_llm_provider, requires_api_key


config = HindsightConfig.from_env()
chatgpt = required = False
chains = {}
overrides = []
missing = []
# A mandatory key may be supplied after setup. Account for it before launch.
global_key = bool(config.llm_api_key) or requires_api_key(config.llm_provider)
routes = {"": (config.llm_provider, config.llm_model, config.llm_base_url, global_key)}

# Hindsight resolves models in from_env but MemoryEngine inherits credentials
# and endpoints independently. Only refresh and vision reset a provider's URL.
parents = {"mental_model_refresh": "reflect", "vlm": "retain"}
for operation in ("", "retain", "reflect", "consolidation", "mental_model_refresh", "vlm"):
    prefix = "vlm_" if operation == "vlm" else (operation + "_" if operation else "") + "llm_"
    source = parents.get(operation, "")
    parent, parent_model, parent_url, parent_key = routes[source]
    provider = getattr(config, prefix + "provider")
    model = getattr(config, prefix + "model")
    url = getattr(config, prefix + "base_url")
    key = getattr(config, prefix + "api_key")
    target = provider or parent
    # MemoryEngine inherits indexed members and strategy independently.
    # Vision uses a single model only when explicitly configured.
    if operation == "vlm" and not (provider or model or url or key):
        continue
    members, strategy = (), None
    if operation != "vlm":
        inherited, policy = chains.get(source, ((), None))
        members = getattr(config, prefix + "members") or inherited
        strategy = getattr(config, prefix + "strategy") or policy
        chains[operation] = members, strategy
        if members and (getattr(config, prefix + "members") or getattr(config, prefix + "strategy")):
            choices = ", ".join(f"{m.provider} / {m.model}" for m in members)
            mode = strategy.mode if strategy else "inactive without strategy"
            overrides.append(f"{operation or 'global'} chain ({mode}): {choices}")
    # Only retain reads item metadata. Other operations stay on the primary.
    # https://hindsight.ai/oss/developer/configuration#metadata-routing
    if strategy and strategy.mode == "metadata":
        used = {route.member for route in strategy.routes} if operation == "retain" else set()
        members = [member for index, member in enumerate(members, 1) if index in used]
    providers = [target.lower()]
    if strategy:
        providers.extend(m.provider.lower() for m in members)
    if "chatgpt" in providers:
        chatgpt = True
        # Failover and round-robin can try another member. Metadata routes
        # pin requests to a single provider. Do not change Hindsight routing.
        required |= all(p == "chatgpt" for p in providers) or bool(strategy and strategy.mode == "metadata")
    if not operation:
        continue
    reset = operation in parents and provider
    endpoint = url if reset else url or parent_url
    needs_key = requires_api_key(target)
    routes[operation] = target, model or parent_model, endpoint, bool(key) or parent_key or needs_key
    if not (provider or model or url or key):
        continue
    overrides.append(f"{operation}: {target} / {model or parent_model}")
    if target.lower() == "chatgpt":
        # ChatGPTLLM discards both inherited arguments. Other providers can
        # still inherit them, including children of this route. See managed-memory.md.
        continue
    env = "HINDSIGHT_API_" + prefix.upper()
    if (target, endpoint) != (parent, parent_url) and (parent_key or needs_key) and not (key or "").strip():
        missing.append(env + "API_KEY")
    if target != parent and not (reset or url) and config.get_llm_base_url():
        missing.append(env + "BASE_URL")

print(json.dumps({
    "version": __version__,
    "chatgpt": chatgpt,
    "chatgptRequired": required,
    "provider": config.llm_provider,
    "model": config.llm_model,
    "effort": config.llm_reasoning_effort,
    "needsKey": requires_api_key(config.llm_provider),
    "hasKey": bool((config.llm_api_key or "").strip()),
    "hasDefault": config.llm_provider.lower() in PROVIDER_DEFAULT_MODELS,
    "explicitOnly": config.llm_provider.lower() == "litellmrouter" or is_custom_llm_provider(config.llm_provider),
    "overrides": overrides,
    "missing": missing,
}))

"""Report installed generation choices only. See docs/managed-memory.md."""

import json

from hindsight_api import HindsightConfig, __version__
from hindsight_api.config import PROVIDER_DEFAULT_MODELS
from hindsight_api.provider_auth import is_custom_llm_provider, requires_api_key


config = HindsightConfig.from_env()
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
    members = getattr(config, prefix + "members", ())
    if members:
        choices = ", ".join(f"{m.provider} / {m.model}" for m in members)
        overrides.append(f"{operation or 'global'} chain: {choices}")
    if not operation:
        continue
    parent, parent_model, parent_url, parent_key = routes[parents.get(operation, "")]
    provider = getattr(config, prefix + "provider")
    model = getattr(config, prefix + "model")
    url = getattr(config, prefix + "base_url")
    key = getattr(config, prefix + "api_key")
    target = provider or parent
    reset = operation in parents and provider
    endpoint = url if reset else url or parent_url
    needs_key = requires_api_key(target)
    routes[operation] = target, model or parent_model, endpoint, bool(key) or parent_key or needs_key
    if not (provider or model or url or key):
        continue
    env = "HINDSIGHT_API_" + prefix.upper()
    if (target, endpoint) != (parent, parent_url) and (parent_key or needs_key) and not (key or "").strip():
        missing.append(env + "API_KEY")
    if target != parent and not (reset or url) and config.get_llm_base_url():
        missing.append(env + "BASE_URL")
    overrides.append(f"{operation}: {target} / {model or parent_model}")

print(json.dumps({
    "version": __version__,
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

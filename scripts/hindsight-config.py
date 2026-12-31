"""Report installed generation choices only. See docs/managed-memory.md."""

import json
import os
from contextlib import redirect_stdout
from functools import cache
from importlib.metadata import PackageNotFoundError, distribution
from importlib.util import find_spec
from io import StringIO

from hindsight_api import HindsightConfig, __version__
from hindsight_api.config import DEFAULT_RERANKER_OPENROUTER_BASE_URL, PROVIDER_DEFAULT_MODELS
from hindsight_api.provider_auth import is_custom_llm_provider, requires_api_key


try:
    config = HindsightConfig.from_env()
except ValueError as error:
    # The native parser names the variable but includes private JSON errors.
    name = str(error).split(":", 1)[0].removeprefix("Invalid ")
    if name in os.environ and name.endswith("_LITELLMROUTER_CONFIG"):
        print(json.dumps({"invalidRouter": name}))
        raise SystemExit
    raise
# Hindsight 1.3.1 always dispatches to the "default" group. LiteLLM owns
# deployment validation. Starting Router here can initialize real clients.
def check_router(value, prefix):
    deployments = value.get("model_list") if isinstance(value, dict) else None
    if not isinstance(deployments, list) or not any(
        isinstance(row, dict) and row.get("model_name") == "default" for row in deployments
    ):
        missing.append("HINDSIGHT_API_" + prefix.upper() + "LITELLMROUTER_CONFIG")


# A LiteLLM model can select its own service even if the Hindsight
# provider and URL are unchanged. Compare with the installed resolver
# only when a credential could move. See docs/managed-memory.md.
@cache
def backend(model, base):
    os.environ["LITELLM_LOCAL_MODEL_COST_MAP"] = "True"
    # The resolver can print provider diagnostics, including private URLs.
    with redirect_stdout(StringIO()):
        from litellm import get_llm_provider
        try:
            resolved, provider, _, endpoint = get_llm_provider(model=model, api_base=base or None)
            # Hugging Face accepts an endpoint in the model itself. Its
            # HTTP adapter resolves the final URL after provider selection.
            if provider == "huggingface":
                from litellm import HuggingFaceChatConfig
                endpoint = HuggingFaceChatConfig().get_complete_url(
                    api_base=endpoint, api_key=None, model=resolved, optional_params={}, litellm_params={}
                )
        except Exception:
            return None
    return provider, endpoint


def different_backend(before, after, base):
    if before == after:
        return False
    current = backend(before, base)
    return not current or current != backend(after, base)


previous = os.getenv("JOBBER_PREVIOUS_LITELLM_MODEL")
if previous and config.llm_api_key and different_backend(previous, config.llm_model, config.llm_base_url):
    print(json.dumps({"backendChange": True}))
    raise SystemExit


def local_llm_ready():
    # Hindsight checks for llama_cpp before downloading, but starts the
    # server afterwards. Check both extras without importing native code.
    # See docs/managed-memory.md#built-in-llamacpp.
    if find_spec("llama_cpp") is None:
        return False
    from packaging.requirements import Requirement

    try:
        for name, extra in (("hindsight-api-slim", "local-llm"), ("llama-cpp-python", "server")):
            for raw in distribution(name).requires or []:
                req = Requirement(raw)
                if req.marker and req.marker.evaluate({"extra": extra}) and not req.marker.evaluate({"extra": ""}):
                    if distribution(req.name).version not in req.specifier:
                        return False
    except PackageNotFoundError:
        return False
    return True


def model_label(model):
    return "private model URL" if model and "://" in model else model


def foreign_federation(provider, endpoint):
    # The Anthropic SDK binds the identity exchange to the API base.
    # The official /v1 spelling has already been normalized by the launcher.
    return (provider.lower() == "anthropic" and os.getenv("ANTHROPIC_FEDERATION_RULE_ID")
            and endpoint and endpoint.rstrip("/") != "https://api.anthropic.com")


chatgpt = required = llamacpp = False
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
    members, strategy, owner = (), None, prefix
    if operation != "vlm":
        inherited, policy, inherited_owner = chains.get(source, ((), None, prefix))
        members = getattr(config, prefix + "members")
        if not members:
            members, owner = inherited, inherited_owner
        strategy = getattr(config, prefix + "strategy") or policy
        chains[operation] = members, strategy, owner
        if members and (getattr(config, prefix + "members") or getattr(config, prefix + "strategy")):
            choices = ", ".join(f"{m.provider} / {model_label(m.model)}" for m in members)
            mode = strategy.mode if strategy else "inactive without strategy"
            overrides.append(f"{operation or 'global'} chain ({mode}): {choices}")
    # Only retain reads item metadata. Other operations stay on the primary.
    # https://hindsight.ai/oss/developer/configuration#metadata-routing
    providers = [target.lower()]
    if strategy:
        used = None
        if strategy.mode == "metadata":
            used = {route.member for route in strategy.routes} if operation == "retain" else set()
        for index, member in enumerate(members, 1):
            if used is not None and index not in used:
                continue
            providers.append(member.provider.lower())
            if foreign_federation(member.provider, member.base_url) and not member.api_key:
                missing.append(f"HINDSIGHT_API_{owner.upper()}{index}_API_KEY")
            if member.provider.lower() == "litellmrouter":
                check_router(member.litellmrouter_config or config.llm_litellmrouter_config, f"{owner}{index}_")
    if target.lower() == "litellmrouter" and operation != "vlm" and (
        not operation or parent.lower() != "litellmrouter" or getattr(config, prefix + "litellmrouter_config")
    ):
        fallback = config.reflect_llm_litellmrouter_config if operation == "mental_model_refresh" else None
        check_router(getattr(config, prefix + "litellmrouter_config") or fallback or config.llm_litellmrouter_config,
                     prefix)
    llamacpp |= "llamacpp" in providers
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
    overrides.append(f"{operation}: {target} / {model_label(model or parent_model)}")
    if target.lower() in {"chatgpt", "litellmrouter", "llamacpp"}:
        # These discard the inherited key and URL. Other providers can
        # still inherit them, including children of this route. See managed-memory.md.
        continue
    env = "HINDSIGHT_API_" + prefix.upper()
    if not (key or "").strip():
        different = (target.lower(), endpoint) != (parent.lower(), parent_url)
        if not different and target.lower() == "litellm" and parent_key and model:
            different = different_backend(parent_model, model, endpoint)
        if (different and (parent_key or needs_key)) or foreign_federation(target, endpoint):
            missing.append(env + "API_KEY")
    if target.lower() != "gemini" and target != parent and not (reset or url) and config.get_llm_base_url():
        missing.append(env + "BASE_URL")

# Hindsight 1.3.1 can silently send the generation key to a different
# embedding or reranking service. Check only active routes. Explicit side
# keys win, then shared service keys, then the LLM fallback. See managed-memory.md.
def check_embeddings(settings, side=""):
    target = settings.embeddings_provider.lower()
    if target == "google" and settings.embeddings_vertexai_project_id:
        return  # Vertex uses its own credentials
    provider = "gemini" if target == "google" else target
    if provider not in {"openai", "openrouter", "requesty", "gemini"}:
        return
    suffix = "EMBEDDINGS_" + provider.upper() + "_API_KEY"
    own = "HINDSIGHT_API_" + side + suffix
    if os.getenv(own):
        return
    # A side can override the address independently of the main key. An
    # explicitly empty side key clears that inheritance in Hindsight.
    if side and own not in os.environ and os.getenv("HINDSIGHT_API_" + suffix):
        if provider == "openai" and openai_url(settings) != openai_url(config):
            missing.append(own)
        return
    if provider in {"openrouter", "requesty"} and os.getenv("HINDSIGHT_API_" + provider.upper() + "_API_KEY"):
        return
    url = settings.embeddings_openai_base_url if provider == "openai" else None
    if not shared_endpoint(provider, url):
        missing.append(own)


def openai_url(settings):
    return (settings.embeddings_openai_base_url or "https://api.openai.com/v1").rstrip("/")


def shared_endpoint(provider, url):
    if config.llm_provider.lower() != provider:
        return False
    default = {"openai": "https://api.openai.com/v1", "openrouter": "https://openrouter.ai/api/v1",
               "requesty": "https://router.requesty.ai/v1"}.get(provider, "")
    return (url or default).rstrip("/") == (config.llm_base_url or default).rstrip("/")


if not (config.query_embeddings and config.passage_embeddings):
    check_embeddings(config)
for prefix, settings in (("QUERY_", config.query_embeddings), ("PASSAGE_", config.passage_embeddings)):
    if settings:
        check_embeddings(settings, prefix)
if config.kb_embeddings_provider == "text" and config.kb_text_embeddings:
    check_embeddings(config.kb_text_embeddings, "KB_TEXT_")
elif config.kb_embeddings_provider == "gemini" and not config.kb_embeddings_api_key:
    # Vertex creates a separate project-bound client. The Gemini branch
    # alone falls through the global embedding slot to the LLM key.
    if not os.getenv("HINDSIGHT_API_EMBEDDINGS_GEMINI_API_KEY") and not shared_endpoint("gemini", None):
        missing.append("HINDSIGHT_API_KB_EMBEDDINGS_API_KEY")
if config.reranker_provider.lower() == "openrouter" and not os.getenv("HINDSIGHT_API_RERANKER_OPENROUTER_API_KEY"):
    if (config.reranker_openrouter_base_url != DEFAULT_RERANKER_OPENROUTER_BASE_URL or
            not (os.getenv("HINDSIGHT_API_OPENROUTER_API_KEY") or shared_endpoint("openrouter", None))):
        missing.append("HINDSIGHT_API_RERANKER_OPENROUTER_API_KEY")

print(json.dumps({
    "structuredOutputInPrompt": config.llm_structured_output_in_prompt,
    "maxCompletion": config.retain_max_completion_tokens if (
        routes["retain"][0].lower() == config.llm_provider.lower() and routes["retain"][1] == config.llm_model
    ) else None,
    "version": __version__,
    "chatgpt": chatgpt,
    "chatgptRequired": required,
    "provider": config.llm_provider,
    "model": config.llm_model,
    "effort": config.llm_reasoning_effort,
    "needsKey": requires_api_key(config.llm_provider),
    "hasKey": bool((config.llm_api_key or "").strip()),
    "llamacpp": llamacpp,
    "missingLlamaCpp": llamacpp and not local_llm_ready(),
    "hasDefault": config.llm_provider.lower() in PROVIDER_DEFAULT_MODELS,
    "explicitOnly": config.llm_provider.lower() == "litellmrouter" or is_custom_llm_provider(config.llm_provider),
    "overrides": overrides,
    "missing": list(dict.fromkeys(missing)),
}))

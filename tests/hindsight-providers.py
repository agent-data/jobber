"""Check the installed generation factory without loading the memory engine."""
import ast
import json
import os
import re
from importlib.metadata import distribution

from hindsight_api.provider_auth import requires_api_key


installed = distribution("hindsight-api-slim")
wrapper = installed.locate_file("hindsight_api/engine/llm_wrapper.py")
tree = ast.parse(wrapper.read_text())
# 1.3.1's validator includes LiteLLM Router. The defaults omit that client.
# A moved or ambiguous assignment needs a fresh source review.
[names] = [
    ast.literal_eval(node.value)
    for node in ast.walk(tree)
    if isinstance(node, ast.Assign) and getattr(node.targets[0], "id", None) == "valid_providers"
]
clients = sorted(set(names) - {"mock", "none"})
keyless = [name for name in clients if not requires_api_key(name)]
# This leaf predicate only tests presence. No exchange or credentials.
os.environ["ANTHROPIC_FEDERATION_RULE_ID"] = "local input"
federated = [name for name in clients if name not in keyless and not requires_api_key(name)]
# CLI-backed clients can accept a token as well as an existing login.
# Look for declared credential names in the installed code, never values.
cli_tokens = {}
for module in (wrapper.parent / "providers").glob("*_llm.py"):
    keys = {
        node.value for node in ast.walk(ast.parse(module.read_text()))
        if isinstance(node, ast.Constant) and isinstance(node.value, str)
        and re.fullmatch(r"[A-Z_]+_(KEY|TOKEN|SECRET|CREDENTIALS)", node.value)
    }
    if keys:
        cli_tokens[module.stem.removesuffix("_llm").replace("_", "-")] = sorted(keys)
print(json.dumps({
    "version": installed.version,
    "cliTokens": cli_tokens,
    "clients": clients,
    "keyless": keyless,
    "federated": federated,
}))

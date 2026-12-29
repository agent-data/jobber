"""Hindsight 1.3.1 has no public model-list operation. See managed-memory.md."""

import asyncio
import json
import unicodedata

import httpx
from hindsight_api import __version__


def label(value):
    if not (isinstance(value, str) and value.strip() and
            all(unicodedata.category(char) not in {"Cc", "Cf"} for char in value)):
        raise ValueError()
    return value


async def discover():
    if __version__ != "1.3.1":
        return {"error": "version"}
    from hindsight_api.engine.providers.chatgpt_auth import ChatGPTAuth, ChatGPTLoginRequiredError, default_home

    try:
        token = await ChatGPTAuth.shared(default_home()).get_access_token()
    except ChatGPTLoginRequiredError:
        return {"error": "login"}
    async with httpx.AsyncClient(follow_redirects=False, timeout=15) as client:
        response = await client.get("https://api.openai.com/v1/models",
                                    headers={"Authorization": "Bearer " + token})
    if response.status_code != 200:
        return {"error": response.status_code}
    models = response.json()["models"]
    if not isinstance(models, list):
        raise ValueError()
    return {"models": [{"id": label(row["slug"]), "name": label(row["display_name"])}
                       for row in models if row["visibility"] == "list"]}


try:
    print(json.dumps(asyncio.run(discover())))
except Exception:
    # The manager, transport and provider can all include secrets in errors.
    print(json.dumps({"error": "unavailable"}))

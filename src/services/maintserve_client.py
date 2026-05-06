import os
import re
import json
import requests

MAINTSERVE_BASE_URL = os.getenv("MAINTSERVE_BASE_URL", "http://localhost:8000/api/v1")
MAINTSERVE_API_KEY  = os.getenv("MAINTSERVE_API_KEY", "ms_admin_default_key_change_me")
MAINTSERVE_MODEL    = os.getenv("MAINTSERVE_MODEL", "Qwen/Qwen3-VL-8B-Instruct")


def call_maintserve(
    messages: list[dict],
    max_tokens: int = 2048,
    temperature: float = 0.2,
) -> str:
    """POST to MaintServe chat completions endpoint; return raw content string."""
    resp = requests.post(
        f"{MAINTSERVE_BASE_URL.rstrip('/')}/chat/completions",
        headers={
            "X-API-Key": MAINTSERVE_API_KEY,
            "Content-Type": "application/json",
        },
        json={
            "model": MAINTSERVE_MODEL,
            "messages": messages,
            "max_tokens": max_tokens,
            "temperature": temperature,
        },
        timeout=5000000,
    )
    resp.raise_for_status()
    return resp.json()["choices"][0]["message"]["content"]


def _extract_json(text: str):
    """
    Parse JSON from a model response that may be wrapped in markdown code blocks
    or contain surrounding prose.
    Tries in order: direct parse → ```json block → bare [ or { fragment.
    """
    text = text.strip()
    try:
        return json.loads(text)
    except Exception:
        pass

    m = re.search(r"```(?:json)?\s*([\s\S]*?)```", text)
    if m:
        try:
            return json.loads(m.group(1).strip())
        except Exception:
            pass

    for ch in ("[", "{"):
        idx = text.find(ch)
        if idx >= 0:
            try:
                return json.loads(text[idx:])
            except Exception:
                pass

    raise ValueError(f"No valid JSON found in model response: {text[:300]}")

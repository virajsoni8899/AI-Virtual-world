"""Model providers for the example agent. Each is an async function:

    provider(messages, json_schema) -> raw JSON text

Ollama (local, free) is the default. Set AGENT_PROVIDER to switch:
    ollama     AGENT_MODEL (default llama3.2:3b), OLLAMA_URL (default http://127.0.0.1:11434)
    anthropic  AGENT_MODEL (default claude-opus-5-6); credentials from `ant auth login`
               or ANTHROPIC_API_KEY  (see anthropic_provider.py)
    openai     any OpenAI-compatible server: OPENAI_BASE_URL, AGENT_MODEL, OPENAI_API_KEY
"""

from __future__ import annotations

import copy
import os
from collections.abc import Awaitable, Callable
from typing import Any

import httpx

THOUGHT_MAX_CHARS = 90  # nobody sees it, and every word takes a small model a tenth of a second
DEFAULT_MODEL = "llama3.2:3b"
OLLAMA = "http://127.0.0.1:11434"
Provider = Callable[[list[dict[str, str]], dict[str, Any]], Awaitable[str]]


def short_thought(schema: dict[str, Any]) -> dict[str, Any]:
    """Small models write what they are about to say as their thought too: when there is someone
    to talk to, leave the thought out; alone, a short one helps them choose."""
    schema = copy.deepcopy(schema)
    if "say" in schema["properties"]:
        schema["properties"].pop("thought", None)
        schema["required"] = [r for r in schema["required"] if r != "thought"]
    elif "thought" in schema["properties"]:
        schema["properties"]["thought"]["maxLength"] = THOUGHT_MAX_CHARS
    return schema


async def installed(url: str = OLLAMA) -> set[str]:
    """The models this Ollama has; nothing if it is not running yet."""
    try:
        async with httpx.AsyncClient(timeout=5) as client:
            r = await client.get(f"{url}/api/tags")
            r.raise_for_status()
            return {m["name"] for m in r.json()["models"]}
    except httpx.HTTPError:
        return set()


def ollama(
    model: str = DEFAULT_MODEL,
    url: str = OLLAMA,
    timeout_s: float = 120.0,
    temperature: float = 0.8,
) -> Provider:
    """A local Ollama model. Small CPU-only models can take 5-15 s per answer."""

    async def call(messages: list[dict[str, str]], schema: dict[str, Any]) -> str:
        async with httpx.AsyncClient(timeout=timeout_s) as client:
            r = await client.post(
                f"{url}/api/chat",
                json={
                    "model": model,
                    "messages": messages,
                    "stream": False,
                    "format": short_thought(schema),  # Ollama holds the answer to this schema
                    "think": False,
                    "options": {"temperature": temperature, "num_predict": 160, "num_ctx": 4096},
                },
            )
            r.raise_for_status()
            return str(r.json()["message"]["content"])

    return call


def openai_compatible(
    base_url: str, model: str, api_key: str | None = None, timeout_s: float = 120.0
) -> Provider:
    """Any server that speaks the OpenAI chat-completions format (LM Studio, vLLM, ...)."""

    async def call(messages: list[dict[str, str]], schema: dict[str, Any]) -> str:
        headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}
        async with httpx.AsyncClient(timeout=timeout_s) as client:
            r = await client.post(
                f"{base_url.rstrip('/')}/chat/completions",
                headers=headers,
                json={
                    "model": model,
                    "messages": messages,
                    "response_format": {
                        "type": "json_schema",
                        "json_schema": {"name": "decision", "schema": schema},
                    },
                },
            )
            r.raise_for_status()
            return str(r.json()["choices"][0]["message"]["content"])

    return call


def from_env() -> Provider:
    kind = os.environ.get("AGENT_PROVIDER", "ollama").lower()
    if kind == "ollama":
        return ollama(
            model=os.environ.get("AGENT_MODEL", DEFAULT_MODEL),
            url=os.environ.get("OLLAMA_URL", OLLAMA),
        )
    if kind == "anthropic":
        from anthropic_provider import anthropic_provider  # imported only when chosen

        return anthropic_provider(model=os.environ.get("AGENT_MODEL", "claude-opus-5-6"))
    if kind == "openai":
        return openai_compatible(
            base_url=os.environ["OPENAI_BASE_URL"],
            model=os.environ["AGENT_MODEL"],
            api_key=os.environ.get("OPENAI_API_KEY"),
        )
    raise ValueError(f"unknown AGENT_PROVIDER {kind!r} (use ollama, anthropic or openai)")

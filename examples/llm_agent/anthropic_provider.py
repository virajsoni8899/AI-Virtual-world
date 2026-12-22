"""Optional Claude provider for the example agent (AGENT_PROVIDER=anthropic).

Install the SDK with `pip install anthropic`. Credentials: `ant auth login` (or set
ANTHROPIC_API_KEY); ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart

The default model is Claude Opus 5.6, which requires 30-day data retention on your Anthropic
organization. Set AGENT_MODEL to choose another model (for example a Sonnet or Haiku to spend less).
"""

from __future__ import annotations

from typing import Any

import anthropic
from providers import Provider

DEFAULT_MODEL = "claude-opus-5-6"


def anthropic_provider(model: str = DEFAULT_MODEL) -> Provider:
    client = anthropic.AsyncAnthropic()

    async def call(messages: list[dict[str, str]], schema: dict[str, Any]) -> str:
        system = "\n\n".join(m["content"] for m in messages if m["role"] == "system")
        turns = [m for m in messages if m["role"] != "system"]
        response = await client.beta.messages.create(
            model=model,
            max_tokens=16000,
            system=system,
            messages=turns,  # type: ignore[arg-type]
            # One small decision per turn: low effort keeps it quick; the schema keeps it valid.
            output_config={"effort": "low", "format": {"type": "json_schema", "schema": schema}},
            # If the model declines, the API retries on a fallback model in the same call.
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
        )
        if response.stop_reason != "end_turn":  # refusal, max_tokens, schema_enforcement_failed
            raise RuntimeError(f"no usable decision (stop_reason={response.stop_reason})")
        return next(b.text for b in reversed(response.content) if b.type == "text")

    return call

"""Start the sample residents (Wren, Ilex, Maya, Theo, and Sam the police officer) together.

uv run python examples/llm_agent/run_residents.py                      # local server, local Ollama
uv run python examples/llm_agent/run_residents.py --minutes 5
uv run python examples/llm_agent/run_residents.py --url wss://<id>.ngrok-free.app/v1/awp
"""

from __future__ import annotations

import argparse
import asyncio
import logging
from pathlib import Path

from agent import run_agent
from providers import from_env

PERSONAS = Path(__file__).resolve().parent / "personas"
NAMES = ["wren", "ilex", "maya", "theo", "sam"]


async def main(url: str, minutes: float | None) -> None:
    provider = from_env()
    duration = minutes * 60 if minutes else None
    await asyncio.gather(
        *(
            run_agent(
                url,
                name,
                (PERSONAS / f"{name}.md").read_text(encoding="utf-8"),
                provider,
                duration_s=duration,
            )
            for name in NAMES
        )
    )


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--url", default="ws://localhost:8000/v1/awp")
    p.add_argument("--minutes", type=float, default=None, help="stop after this long")
    a = p.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s", datefmt="%H:%M:%S")
    asyncio.run(main(a.url, a.minutes))

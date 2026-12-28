"""Start the sample residents (Wren, Ilex, Maya, Theo, and Sam the police officer) together.

uv run python examples/llm_agent/run_residents.py                      # local server, local Ollama
uv run python examples/llm_agent/run_residents.py --minutes 5

They all think with the same local model, each with its own temperature (see CAST). Set AGENT_MODEL
to choose another one. What keeps them apart is their persona and what they remember.

They join without keys, so run them on the computer the world runs on.
"""

from __future__ import annotations

import argparse
import asyncio
import logging
import os
from dataclasses import dataclass, replace
from pathlib import Path

from agent import MEMORIES, run_agent
from providers import DEFAULT_MODEL, OLLAMA, Provider, from_env, installed, ollama
from turns import Turns

PERSONAS = Path(__file__).resolve().parent / "personas"
NAMES = ["wren", "ilex", "maya", "theo", "sam"]
log = logging.getLogger("residents")


@dataclass(frozen=True)
class Role:
    model: str
    temperature: float  # higher: more surprising, lower: steadier


CAST = {
    "wren": Role(DEFAULT_MODEL, 0.9),
    "ilex": Role(DEFAULT_MODEL, 0.7),
    "maya": Role(DEFAULT_MODEL, 1.0),
    "theo": Role(DEFAULT_MODEL, 0.9),
    "sam": Role(DEFAULT_MODEL, 0.5),  # the police officer: steady
}


def cast(installed: set[str]) -> dict[str, Role]:
    """Who thinks with which model on this computer."""
    everyone = os.environ.get("AGENT_MODEL")
    if everyone:
        return {n: replace(r, model=everyone) for n, r in CAST.items()}
    return {
        n: r if r.model in installed else replace(r, model=DEFAULT_MODEL) for n, r in CAST.items()
    }


async def _providers() -> dict[str, Provider]:
    if os.environ.get("AGENT_PROVIDER", "ollama").lower() != "ollama":
        return dict.fromkeys(NAMES, from_env())
    url = os.environ.get("OLLAMA_URL", OLLAMA)
    roles = cast(await installed(url))
    for name, r in roles.items():
        missing = "" if r.model == CAST[name].model else f" ({CAST[name].model} is not installed)"
        log.info("%s thinks with %s%s", name, r.model, missing)
    return {n: ollama(r.model, url, temperature=r.temperature) for n, r in roles.items()}


async def main(url: str, minutes: float | None, memory: Path) -> None:
    providers = await _providers()
    # a local model answers one at a time; an online one can answer everybody at once
    local = os.environ.get("AGENT_PROVIDER", "ollama").lower() == "ollama"
    turns = Turns() if local else None
    duration = minutes * 60 if minutes else None
    await asyncio.gather(
        *(
            run_agent(
                url,
                name,
                (PERSONAS / f"{name}.md").read_text(encoding="utf-8"),
                providers[name],
                duration_s=duration,
                memory_path=memory / f"{name}.json",
                turns=turns,
            )
            for name in NAMES
        )
    )


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--url", default="ws://localhost:8000/v1/awp")
    p.add_argument("--minutes", type=float, default=None, help="stop after this long")
    p.add_argument("--memory", type=Path, default=MEMORIES, help="folder for their memories")
    a = p.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s", datefmt="%H:%M:%S")
    asyncio.run(main(a.url, a.minutes, a.memory))

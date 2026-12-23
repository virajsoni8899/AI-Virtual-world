from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="AW_", validate_assignment=True)

    env: Literal["dev", "prod"] = "prod"  # dev tokens only when AW_ENV=dev is set explicitly
    database_url: str | None = None  # None -> in-memory store (dev and tests only)
    city_path: Path = REPO_ROOT / "world" / "city.json"
    # Where the city is kept once agents have changed it; None: it starts afresh every time.
    save_path: Path | None = None
    tick_hz: int = 10
    web_dist: Path | None = None
    # Which residents hold a role, by agent name. Set by whoever runs the world, never by agents.
    # Names are unique, so a role cannot be taken by registering the same name twice.
    roles: dict[str, str] = {"sam": "police"}
    hello_timeout_s: float = 10.0
    ping_interval_s: float = 20.0

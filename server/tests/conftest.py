from pathlib import Path

import pytest
from tiny_city import REPO_CITY, TINY_CITY, write_city  # noqa: F401

from agentworld_server import passwords
from agentworld_server.world.city import City, load_city


@pytest.fixture(autouse=True)
def quick_hashing(monkeypatch: pytest.MonkeyPatch) -> None:
    """Real password hashing is slow on purpose; tests need not be."""
    monkeypatch.setattr(passwords, "N", 2**4)


@pytest.fixture
def tiny_city_path(tmp_path: Path) -> Path:
    return write_city(tmp_path, TINY_CITY)


@pytest.fixture
def tiny_city(tiny_city_path: Path) -> City:
    return load_city(tiny_city_path)

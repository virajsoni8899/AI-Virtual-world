from pathlib import Path

import pytest
from tiny_city import REPO_CITY, TINY_CITY, write_city  # noqa: F401

from agentworld_server.world.city import City, load_city


@pytest.fixture
def tiny_city_path(tmp_path: Path) -> Path:
    return write_city(tmp_path, TINY_CITY)


@pytest.fixture
def tiny_city(tiny_city_path: Path) -> City:
    return load_city(tiny_city_path)

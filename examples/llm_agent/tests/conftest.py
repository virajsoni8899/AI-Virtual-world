"""Runs a real Agent World server (in-memory store, dev tokens) on a free port for SDK tests."""

import socket
import threading
import time
from collections.abc import Iterator

import pytest
import uvicorn

from agentworld_server.app import create_app
from agentworld_server.settings import Settings


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


@pytest.fixture(scope="module")
def server_url() -> Iterator[str]:
    port = _free_port()
    settings = Settings(env="dev", database_url=None, tick_hz=50)
    config = uvicorn.Config(create_app(settings), host="127.0.0.1", port=port, log_level="warning")
    server = uvicorn.Server(config)
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    deadline = time.time() + 10
    while not server.started and time.time() < deadline:
        time.sleep(0.05)
    assert server.started, "test server did not start"
    yield f"ws://127.0.0.1:{port}/v1/awp"
    server.should_exit = True
    thread.join(timeout=5)


# The example agent is a script folder, not a package: make its modules importable in tests.
import sys  # noqa: E402
from pathlib import Path  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

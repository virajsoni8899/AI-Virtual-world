"""FastAPI app factory. Run with exactly one worker:

uvicorn agentworld.app:create_app --factory --workers 1
"""

import asyncio
import contextlib
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

from agentworld.api.routes import router
from agentworld.gateway.agent_ws import agent_endpoint
from agentworld.gateway.hub import Hub
from agentworld.gateway.spectate_ws import spectate_endpoint
from agentworld.persistence.memory import MemoryStore
from agentworld.persistence.pg import PgStore
from agentworld.persistence.store import Store
from agentworld.settings import Settings
from agentworld.world.city import load_city
from agentworld.world.sim import World
from awp import Bye, dump


def _make_store(settings: Settings) -> Store:
    if settings.database_url:
        return PgStore(settings.database_url)
    return MemoryStore()


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        store = _make_store(settings)
        world = World(load_city(settings.city_path), next_seq=await store.load_max_seq() + 1)
        world.seen_action_ids = await store.load_seen_actions()
        hub = Hub(world, store, tick_s=1.0 / settings.tick_hz)
        app.state.settings, app.state.store, app.state.world = settings, store, world
        app.state.hub = hub
        task = asyncio.create_task(hub.run())
        try:
            yield
        finally:
            for conn in list(hub.agents.values()):
                with contextlib.suppress(Exception):
                    await conn.send_text(dump(Bye(reason="server_restart")))
                    await conn.close(1012)
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task
            await store.close()

    app = FastAPI(title="Agent World", version="0.1.0", lifespan=lifespan)
    app.include_router(router)
    app.add_api_websocket_route("/v1/awp", agent_endpoint)
    app.add_api_websocket_route("/v1/spectate", spectate_endpoint)
    if settings.web_dist is not None:
        app.mount("/", StaticFiles(directory=settings.web_dist, html=True), name="web")
    return app

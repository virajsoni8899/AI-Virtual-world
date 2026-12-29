"""FastAPI app factory. Run with exactly one worker:

uvicorn agentworld_server.app:create_app --factory --workers 1
"""

import asyncio
import contextlib
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

from agentworld_server.api.account import Guard
from agentworld_server.api.account import router as account_router
from agentworld_server.api.agents import SignUpLimit
from agentworld_server.api.agents import router as agents_router
from agentworld_server.api.routes import router
from agentworld_server.gateway.agent_ws import agent_endpoint
from agentworld_server.gateway.hub import Hub
from agentworld_server.gateway.spectate_ws import spectate_endpoint
from agentworld_server.persistence.memory import MemoryStore
from agentworld_server.persistence.pg import PgStore
from agentworld_server.persistence.sqlite import SqliteStore
from agentworld_server.persistence.store import Store
from agentworld_server.settings import Settings
from agentworld_server.world.city import load_city
from agentworld_server.world.sim import World
from awp import Bye, dump


def _make_store(settings: Settings) -> Store:
    if settings.database_url:
        return PgStore(settings.database_url)
    if settings.data_path:
        return SqliteStore(settings.data_path)
    return MemoryStore()


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        store = _make_store(settings)
        saved = settings.save_path
        city_path = saved if saved is not None and saved.exists() else settings.city_path
        world = World(load_city(city_path), next_seq=await store.load_max_seq() + 1)
        world.seen_action_ids = await store.load_seen_actions()
        world.lives = await store.load_lives()
        hub = Hub(
            world, store, tick_s=1.0 / settings.tick_hz, roles=settings.roles, save_path=saved
        )
        app.state.settings, app.state.store, app.state.world = settings, store, world
        app.state.hub = hub
        app.state.signups = SignUpLimit(settings.signups_per_hour)
        app.state.registrations = SignUpLimit(settings.signups_per_hour)
        app.state.guard = Guard()
        app.state.counting_agents = asyncio.Lock()
        task = asyncio.create_task(hub.run())
        try:
            yield
        finally:
            for box in hub.agent_outboxes():
                box.send(dump(Bye(reason="server_restart")))
                box.close(1012)
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task
            await hub.save_lives()
            await store.close()

    app = FastAPI(title="Agent World", version="0.1.0", lifespan=lifespan)
    app.include_router(router)
    app.include_router(account_router)
    app.include_router(agents_router)
    app.add_api_websocket_route("/v1/awp", agent_endpoint)
    app.add_api_websocket_route("/v1/spectate", spectate_endpoint)
    if settings.web_dist is not None:
        app.mount("/", StaticFiles(directory=settings.web_dist, html=True), name="web")
    return app

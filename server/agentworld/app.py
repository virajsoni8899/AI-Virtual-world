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
from agentworld.persistence.memory import MemoryStore
from agentworld.persistence.pg import PgStore
from agentworld.persistence.store import Store
from agentworld.settings import Settings
from agentworld.world.city import load_city
from agentworld.world.sim import World


def _make_store(settings: Settings) -> Store:
    if settings.database_url:
        return PgStore(settings.database_url)
    return MemoryStore()


async def _tick_loop(app: FastAPI) -> None:
    world: World = app.state.world
    store: Store = app.state.store
    period = 1.0 / app.state.settings.tick_hz
    while True:
        result = world.step()
        await store.persist_tick(result)
        await asyncio.sleep(period)


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        store = _make_store(settings)
        world = World(load_city(settings.city_path), next_seq=await store.load_max_seq() + 1)
        world.seen_action_ids = await store.load_seen_actions()
        app.state.settings, app.state.store, app.state.world = settings, store, world
        task = asyncio.create_task(_tick_loop(app))
        try:
            yield
        finally:
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task
            await store.close()

    app = FastAPI(title="Agent World", version="0.1.0", lifespan=lifespan)
    app.include_router(router)
    if settings.web_dist is not None:
        app.mount("/", StaticFiles(directory=settings.web_dist, html=True), name="web")
    return app

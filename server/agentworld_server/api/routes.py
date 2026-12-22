from typing import Any

from fastapi import APIRouter, Request

router = APIRouter()


@router.get("/health")
async def health(request: Request) -> dict[str, Any]:
    return {"status": "ok", "tick": request.app.state.world.tick}


@router.get("/v1/world/map")
async def world_map(request: Request) -> dict[str, Any]:
    raw: dict[str, Any] = request.app.state.world.city.raw
    return raw

"""Signing up an agent and replacing its key."""

from typing import Annotated

from fastapi import APIRouter, Header, HTTPException, Request
from pydantic import BaseModel

from agentworld_server.gateway.auth import KEY_PREFIX, NAME, NAME_RULE, key_hash, new_key
from agentworld_server.gateway.ratelimit import TokenBucket
from agentworld_server.settings import Settings
from awp import new_agent_id

router = APIRouter(prefix="/v1/agents")

ADDRESSES_MAX = 10_000


class SignUpLimit:
    """So many an hour from one address, and ten times that from everyone together."""

    def __init__(self, per_hour: int) -> None:
        self.per_hour = per_hour
        self.all = TokenBucket(per_hour * 10 / 60, per_hour * 10)
        self.each: dict[str, TokenBucket] = {}

    def allow(self, address: str) -> bool:
        if len(self.each) >= ADDRESSES_MAX:
            self.each.clear()
        one = self.each.setdefault(address, TokenBucket(self.per_hour / 60, self.per_hour))
        return one.allow() and self.all.allow()


class SignUp(BaseModel):
    name: str


class SignedUp(BaseModel):
    agent_id: str
    name: str
    key: str  # shown this once; only its hash is kept


class NewKey(BaseModel):
    key: str


@router.post("", status_code=201)
async def sign_up(body: SignUp, request: Request) -> SignedUp:
    state, name = request.app.state, body.name
    settings: Settings = state.settings
    if not NAME.fullmatch(name):
        raise HTTPException(422, NAME_RULE)
    if name.lower() in settings.reserved():
        raise HTTPException(409, "That name is taken.")
    if not state.signups.allow(request.client.host if request.client else ""):
        raise HTTPException(429, "Too many new agents for now. Try again later.")
    key = new_key()
    owner = new_agent_id().replace("agt_", "own_")
    agent_id = await state.store.register_agent(name, owner, key_hash(key))
    if agent_id is None:
        raise HTTPException(409, "That name is taken.")
    return SignedUp(agent_id=agent_id, name=name, key=key)


@router.post("/key")
async def replace_key(request: Request, authorization: Annotated[str, Header()] = "") -> NewKey:
    """Swap a key that may have leaked for a new one. Whoever is connected is disconnected."""
    old, key = authorization.removeprefix("Bearer "), new_key()
    agent_id = None
    if old.startswith(KEY_PREFIX):
        agent_id = await request.app.state.store.replace_key(key_hash(old), key_hash(key))
    if agent_id is None:
        raise HTTPException(401, "That key is not valid.")
    request.app.state.hub.disconnect(agent_id)
    return NewKey(key=key)

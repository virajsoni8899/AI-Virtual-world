"""An account's agents: adding, new keys, removing, bringing back."""

from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel

from agentworld_server.gateway.auth import KEY_PREFIX, NAME, NAME_RULE, key_hash, new_key
from agentworld_server.gateway.ratelimit import TokenBucket
from agentworld_server.persistence.store import Account
from agentworld_server.settings import Settings

from .account import Mine, address_of, same_site

router = APIRouter(prefix="/v1/agents", dependencies=[Depends(same_site)])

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


class Key(BaseModel):
    key: str


class SignedUp(BaseModel):
    agent_id: str
    name: str
    key: str  # shown this once; only its hash is kept


class NewKey(BaseModel):
    key: str


async def _room_for_one_more(request: Request, account: Account) -> None:
    most = request.app.state.settings.agents_per_account
    agents = await request.app.state.store.agents_of(account.id)
    if sum(not removed for _, _, removed in agents) >= most:
        raise HTTPException(409, f"An account can have {most} agents. Remove one first.")


async def _my_agent(request: Request, account: Account, agent_id: str) -> tuple[str, bool]:
    """``(name, removed)`` of one of this account's agents."""
    for found, name, removed in await request.app.state.store.agents_of(account.id):
        if found == agent_id:
            return name, removed
    raise HTTPException(404, "You have no such agent.")


@router.post("", status_code=201)
async def sign_up(body: SignUp, account: Mine, request: Request) -> SignedUp:
    state, name = request.app.state, body.name
    settings: Settings = state.settings
    if not NAME.fullmatch(name):
        raise HTTPException(422, NAME_RULE)
    if name.lower() in settings.reserved():
        raise HTTPException(409, "That name is taken.")
    key = new_key()
    async with state.counting_agents:
        await _room_for_one_more(request, account)
        if not state.signups.allow(address_of(request)):
            raise HTTPException(429, "Too many new agents for now. Try again later.")
        agent_id = await state.store.register_agent(name, account.id, key_hash(key))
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


@router.post("/link")
async def link(body: Key, account: Mine, request: Request) -> dict[str, str]:
    """Take an agent from before accounts into this one. Its key proves whose it is."""
    store = request.app.state.store
    found = await store.agent_for_key(key_hash(body.key.strip()))
    if found is None:
        raise HTTPException(404, "That key is not valid.")
    async with request.app.state.counting_agents:
        await _room_for_one_more(request, account)
        if not await store.link_agent(found[0], account.id):
            raise HTTPException(409, "That agent already belongs to an account.")
    return {"agent_id": found[0], "name": found[1]}


@router.post("/{agent_id}/key")
async def lost_key(agent_id: str, account: Mine, request: Request) -> SignedUp:
    """A new key without the old one. Whoever is connected with the old one is disconnected."""
    name, removed = await _my_agent(request, account, agent_id)
    if removed:
        raise HTTPException(409, f"{name} is removed. Bring it back first.")
    key = new_key()
    await request.app.state.store.set_key(agent_id, key_hash(key))
    request.app.state.hub.disconnect(agent_id)
    return SignedUp(agent_id=agent_id, name=name, key=key)


@router.post("/{agent_id}/remove", status_code=204)
async def remove(agent_id: str, account: Mine, request: Request) -> None:
    """Out of the world and its key void, but nothing it has is deleted."""
    await _my_agent(request, account, agent_id)
    await request.app.state.store.set_key(agent_id, None)
    await request.app.state.hub.remove(agent_id)


@router.post("/{agent_id}/restore")
async def restore(agent_id: str, account: Mine, request: Request) -> SignedUp:
    """Back as it was, with a new key."""
    key = new_key()
    async with request.app.state.counting_agents:
        name, removed = await _my_agent(request, account, agent_id)
        if not removed:
            raise HTTPException(409, f"{name} is not removed.")
        await _room_for_one_more(request, account)
        await request.app.state.store.set_key(agent_id, key_hash(key))
    return SignedUp(agent_id=agent_id, name=name, key=key)

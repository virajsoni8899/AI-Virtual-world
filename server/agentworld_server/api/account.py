"""Registering, logging in and out, and choosing a new password."""

import asyncio
import re
from collections import OrderedDict
from datetime import UTC, datetime, timedelta
from typing import Annotated, Any
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel

from agentworld_server import passwords
from agentworld_server.gateway.auth import NAME
from agentworld_server.gateway.ratelimit import TokenBucket
from agentworld_server.persistence.store import Account, Store
from awp import new_agent_id

COOKIE = "aw_login"
LOGIN_LASTS = timedelta(days=30)
EMAIL = re.compile(r"[^@\s]+@[^@\s]+\.[^@\s]+")
PASSWORD_MIN, PASSWORD_MAX = 10, 200
WRONG = "That username, email or password is not right."


def same_site(request: Request) -> None:
    """A page of another site must not act for whoever is logged in here."""
    origin = request.headers.get("origin")
    if request.method == "GET" or origin is None:
        return
    if urlsplit(origin).netloc.lower() != request.headers.get("host", "").lower():
        raise HTTPException(403, "That request came from another site.")


router = APIRouter(prefix="/v1/account", dependencies=[Depends(same_site)])


class Tries:
    """How often something may be tried per key. Forgets the oldest keys when there are many."""

    def __init__(self, burst: int, per_min: float, keys_max: int = 10_000) -> None:
        self.burst, self.per_min, self.keys_max = burst, per_min, keys_max
        self.buckets: OrderedDict[str, TokenBucket] = OrderedDict()

    def allow(self, key: str) -> bool:
        if key not in self.buckets:
            self.buckets[key] = TokenBucket(self.per_min, self.burst)
            while len(self.buckets) > self.keys_max:
                self.buckets.popitem(last=False)
        self.buckets.move_to_end(key)
        return self.buckets[key].allow()

    def give_back(self, key: str) -> None:
        if bucket := self.buckets.get(key):
            bucket.tokens = min(bucket.burst, bucket.tokens + 1)


class Guard:
    """Checks passwords: a few at a time, off the world's own thread, and only so many tries.

    Someone guessing from one address locks out only that address; the wider limits are for
    guessing from many addresses at one account, or at many accounts from one address.
    """

    def __init__(self) -> None:
        self.here = Tries(burst=5, per_min=5 / 15)
        self.account = Tries(burst=50, per_min=50 / 60)
        self.address = Tries(burst=50, per_min=50 / 15)
        self.workers = asyncio.Semaphore(2)
        self.nobody = passwords.hash_password(passwords.new_token())

    async def hash(self, password: str) -> str:
        async with self.workers:
            return await asyncio.to_thread(passwords.hash_password, password)

    async def check(self, account: Account | None, login: str, password: str, address: str) -> bool:
        who = account.id if account else f"nobody:{login.lower()[:100]}"
        keys = [(self.address, address), (self.here, f"{address} {who}")]
        if account:
            keys.append((self.account, who))
        if not all(limit.allow(key) for limit, key in keys):
            raise HTTPException(429, "Too many wrong tries. Wait 15 minutes, then try again.")
        # A name nobody has takes as long as one somebody has.
        stored = account.password if account else self.nobody
        async with self.workers:
            right = await asyncio.to_thread(passwords.is_password, password, stored)
        if right and account:
            for limit, key in keys:
                limit.give_back(key)
        return right and account is not None


class Register(BaseModel):
    username: str
    email: str
    password: str


class LogIn(BaseModel):
    login: str
    password: str


class ChangePassword(BaseModel):
    old: str
    new: str


class Reset(BaseModel):
    token: str
    password: str


class Me(BaseModel):
    username: str
    agents: list[dict[str, Any]]
    agents_max: int


def address_of(request: Request) -> str:
    return request.client.host if request.client else ""


async def who(request: Request) -> Account | None:
    token = request.cookies.get(COOKIE)
    store: Store = request.app.state.store
    return await store.account_for_login(passwords.token_hash(token)) if token else None


async def logged_in(request: Request) -> Account:
    account = await who(request)
    if account is None:
        raise HTTPException(401, "Log in first.")
    return account


Mine = Annotated[Account, Depends(logged_in)]


def _check_password(password: str, username: str, email: str) -> None:
    if len(password) < PASSWORD_MIN:
        raise HTTPException(422, f"A password has at least {PASSWORD_MIN} characters.")
    if len(password) > PASSWORD_MAX:
        raise HTTPException(422, f"A password has at most {PASSWORD_MAX} characters.")
    if password.lower() in (username.lower(), email.lower()):
        raise HTTPException(422, "Your password can't be your username or email.")


async def _log_in(request: Request, response: Response, account: Account) -> Me:
    token = passwords.new_token()
    until = datetime.now(UTC) + LOGIN_LASTS
    await request.app.state.store.add_login(passwords.token_hash(token), account.id, until)
    https = "https" in (request.url.scheme, request.headers.get("x-forwarded-proto"))
    response.set_cookie(
        COOKIE,
        token,
        max_age=int(LOGIN_LASTS.total_seconds()),
        httponly=True,
        samesite="strict",
        secure=https,
    )
    return await _me(request, account)


async def _me(request: Request, account: Account) -> Me:
    state = request.app.state
    agents = [
        {
            "agent_id": agent_id,
            "name": name,
            "status": "removed"
            if removed
            else "online"
            if state.hub.is_connected(agent_id)
            else "offline",
        }
        for agent_id, name, removed in await state.store.agents_of(account.id)
    ]
    return Me(
        username=account.username, agents=agents, agents_max=state.settings.agents_per_account
    )


@router.get("")
async def me(request: Request, response: Response) -> Me | None:
    """``null`` when nobody is logged in."""
    response.headers["Cache-Control"] = "no-store"
    account = await who(request)
    return await _me(request, account) if account else None


@router.post("", status_code=201)
async def register(body: Register, request: Request, response: Response) -> Me:
    state = request.app.state
    username, email = body.username.strip(), body.email.strip()
    if not NAME.fullmatch(username):
        raise HTTPException(422, "A username is 2 to 24 letters, digits, - or _.")
    if len(email) > 254 or not EMAIL.fullmatch(email):
        raise HTTPException(422, "That email address does not look right.")
    _check_password(body.password, username, email)
    if not state.registrations.allow(address_of(request)):
        raise HTTPException(429, "Too many new accounts for now. Try again later.")
    account = Account(
        new_agent_id().replace("agt_", "own_"),
        username,
        email,
        await state.guard.hash(body.password),
    )
    taken = await state.store.create_account(account)
    if taken == "username":
        raise HTTPException(409, "That username is taken.")
    if taken == "email":
        raise HTTPException(409, "That email already has an account. Log in instead.")
    return await _log_in(request, response, account)


@router.post("/login")
async def log_in(body: LogIn, request: Request, response: Response) -> Me:
    state, login = request.app.state, body.login.strip()
    account = await state.store.find_account(login)
    if not await state.guard.check(account, login, body.password, address_of(request)):
        raise HTTPException(401, WRONG)
    return await _log_in(request, response, account)


@router.post("/logout", status_code=204)
async def log_out(request: Request, response: Response) -> None:
    if token := request.cookies.get(COOKIE):
        await request.app.state.store.end_login(passwords.token_hash(token))
    response.delete_cookie(COOKIE)


@router.post("/password", status_code=204)
async def change_password(
    body: ChangePassword, account: Mine, request: Request, response: Response
) -> None:
    """Ends every login of this account but the one that asks."""
    state = request.app.state
    _check_password(body.new, account.username, account.email)
    if not await state.guard.check(account, account.username, body.old, address_of(request)):
        raise HTTPException(401, "Your current password is not right.")
    await state.store.set_password(account.id, await state.guard.hash(body.new))
    await _log_in(request, response, account)


@router.post("/reset")
async def reset_password(body: Reset, request: Request, response: Response) -> Me:
    state = request.app.state
    account = await state.store.account_for_reset(passwords.token_hash(body.token))
    if account is None:
        raise HTTPException(401, "This link was used already or is too old. Ask for a new one.")
    _check_password(body.password, account.username, account.email)
    await state.store.set_password(account.id, await state.guard.hash(body.password))
    return await _log_in(request, response, account)

"""Accounts, logins and reset links behave the same in every store."""

import os
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from agentworld_server.persistence.memory import MemoryStore
from agentworld_server.persistence.sqlite import SqliteStore
from agentworld_server.persistence.store import Account, Store

NOW = datetime.now(UTC)
SOON, PAST = NOW + timedelta(hours=1), NOW - timedelta(seconds=1)


@pytest.fixture(params=["memory", "sqlite", pytest.param("pg", marks=pytest.mark.pg)])
async def store(request: pytest.FixtureRequest, tmp_path: Path) -> AsyncIterator[Store]:
    made: Store
    if request.param == "memory":
        made = MemoryStore()
    elif request.param == "sqlite":
        made = SqliteStore(tmp_path / "w.db")
    else:
        url = os.environ.get("AW_TEST_DATABASE_URL")
        if not url:
            pytest.skip("AW_TEST_DATABASE_URL not set")
        from test_pg_store import _migrate

        from agentworld_server.persistence.pg import PgStore

        _migrate()
        made = PgStore(url)
    yield made
    await made.close()


ANN = Account("own_ann", "Ann", "ann@example.com", "hash-1")


async def test_an_account_is_found_by_username_or_email(store: Store) -> None:
    assert await store.create_account(ANN) is None
    for login in ("Ann", "ann", "ann@example.com", "ANN@Example.com"):
        assert await store.find_account(login) == ANN
    assert await store.find_account("bob") is None


async def test_username_and_email_can_be_used_once(store: Store) -> None:
    await store.create_account(ANN)
    assert await store.create_account(Account("own_2", "ANN", "b@example.com", "h")) == "username"
    assert await store.create_account(Account("own_3", "Bob", "Ann@example.com", "h")) == "email"
    assert await store.find_account("Bob") is None


async def test_a_login_lasts_until_it_ends(store: Store) -> None:
    await store.create_account(ANN)
    await store.add_login("t1", ANN.id, SOON)
    await store.add_login("t2", ANN.id, PAST)
    assert await store.account_for_login("t1") == ANN
    assert await store.account_for_login("t2") is None
    await store.end_login("t1")
    assert await store.account_for_login("t1") is None


async def test_a_new_password_ends_every_login_and_reset_link(store: Store) -> None:
    await store.create_account(ANN)
    await store.add_login("t1", ANN.id, SOON)
    await store.add_reset("r1", ANN.id, SOON)
    await store.set_password(ANN.id, "hash-2")
    found = await store.find_account("ann")
    assert found is not None and found.password == "hash-2"
    assert await store.account_for_login("t1") is None
    assert await store.account_for_reset("r1") is None


async def test_a_reset_link_works_once_and_only_in_time(store: Store) -> None:
    await store.create_account(ANN)
    await store.add_reset("r1", ANN.id, SOON)
    await store.add_reset("late", ANN.id, PAST)
    assert await store.account_for_reset("late") is None
    assert await store.account_for_reset("r1") == ANN
    await store.set_password(ANN.id, "hash-2")
    assert await store.account_for_reset("r1") is None


async def test_agents_of_an_account(store: Store) -> None:
    await store.create_account(ANN)
    nova = await store.register_agent("Nova", ANN.id, "k1")
    pixel = await store.register_agent("Pixel", ANN.id, "k2")
    await store.register_agent("Other", "own_other", "k3")
    assert nova is not None and pixel is not None
    assert await store.agents_of(ANN.id) == [(nova, "Nova", False), (pixel, "Pixel", False)]


async def test_a_new_key_needs_no_old_one(store: Store) -> None:
    nova = await store.register_agent("Nova", ANN.id, "k1")
    assert nova is not None
    await store.set_key(nova, "k2")
    assert await store.agent_for_key("k1") is None
    assert await store.agent_for_key("k2") == (nova, "Nova")


async def test_a_removed_agent_keeps_its_name_but_no_key(store: Store) -> None:
    await store.create_account(ANN)
    nova = await store.register_agent("Nova", ANN.id, "k1")
    assert nova is not None
    await store.set_key(nova, None)
    assert await store.agent_for_key("k1") is None
    assert await store.agents_of(ANN.id) == [(nova, "Nova", True)]
    assert await store.register_agent("nova", "own_x", "k9") is None
    await store.set_key(nova, "k2")
    assert await store.agents_of(ANN.id) == [(nova, "Nova", False)]


async def test_an_agent_from_before_accounts_can_be_linked_once(store: Store) -> None:
    await store.create_account(ANN)
    await store.create_account(Account("own_bob", "Bob", "bob@example.com", "h"))
    old = await store.register_agent("Old", "own_nobody", "k1")
    assert old is not None
    assert await store.link_agent(old, ANN.id)
    assert await store.agents_of(ANN.id) == [(old, "Old", False)]
    assert not await store.link_agent(old, "own_bob")
    assert await store.agents_of("own_bob") == []


async def test_the_owners_residents_cannot_be_linked(store: Store) -> None:
    await store.create_account(ANN)
    maya = await store.ensure_dev_agent("maya")
    assert maya is not None
    assert not await store.link_agent(maya, ANN.id)


async def test_a_file_from_before_accounts_still_opens(tmp_path: Path) -> None:
    import sqlite3

    path = tmp_path / "old.db"
    with sqlite3.connect(path) as db:
        db.execute(
            "CREATE TABLE agents (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL,"
            " name TEXT NOT NULL UNIQUE COLLATE NOCASE, created_at TEXT NOT NULL)"
        )
        db.execute("INSERT INTO agents VALUES ('agt_1', 'own_dev', 'maya', 'x')")
    db.close()
    for _ in range(2):  # upgrading twice changes nothing
        old = SqliteStore(path)
        assert await old.ensure_dev_agent("maya") == "agt_1"
        assert await old.agents_of("own_dev") == [("agt_1", "maya", False)]
        await old.close()

"""Registering, logging in, and looking after your own agents."""

import logging
import re
import subprocess
import sys
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from agentworld_server import passwords
from agentworld_server.app import create_app
from agentworld_server.settings import Settings

ANN = {"username": "Ann", "email": "ann@example.com", "password": "correct horse battery"}
BOB = {"username": "Bob", "email": "bob@example.com", "password": "another long password"}
Make = Callable[..., Settings]


@pytest.fixture
def make(tiny_city_path: Path, tmp_path: Path) -> Make:
    def settings(**over: Any) -> Settings:
        base = {"env": "prod", "database_url": None, "city_path": tiny_city_path, "tick_hz": 100}
        return Settings(**{**base, "data_path": tmp_path / "data" / "world.db", **over})

    return settings


@pytest.fixture
def c(make: Make) -> Iterator[TestClient]:
    with TestClient(create_app(make())) as client:
        yield client


def second_browser(c: TestClient) -> TestClient:
    """Someone else at the same running world."""
    other = TestClient(c.app)
    other.portal = c.portal
    return other


def register(c: TestClient, who: dict[str, str] = ANN) -> None:
    r = c.post("/v1/account", json=who)
    assert r.status_code == 201, r.text


def log_in(c: TestClient, login: str, password: str) -> int:
    return c.post("/v1/account/login", json={"login": login, "password": password}).status_code


def add(c: TestClient, name: str) -> dict[str, str]:
    r = c.post("/v1/agents", json={"name": name})
    assert r.status_code == 201, r.text
    made: dict[str, str] = r.json()
    return made


def hello(c: TestClient, key: str) -> str:
    with c.websocket_connect("/v1/awp") as ws:
        ws.send_json({"v": "0.1", "type": "hello", "token": key, "versions": ["0.1"]})
        return str(ws.receive_json()["type"])


def mine(c: TestClient) -> dict[str, str]:
    return {a["name"]: a["status"] for a in c.get("/v1/account").json()["agents"]}


# --- registering and logging in -----------------------------------------------------------------


def test_registering_logs_you_in(c: TestClient) -> None:
    assert c.get("/v1/account").json() is None
    register(c)
    me = c.get("/v1/account").json()
    assert me == {"username": "Ann", "agents": [], "agents_max": 5}


def test_log_out_and_in_again(c: TestClient) -> None:
    register(c)
    cookie = c.cookies["aw_login"]
    assert c.post("/v1/account/logout").status_code == 204
    assert c.get("/v1/account").json() is None
    c.cookies.set("aw_login", cookie)  # the old login is over, not only forgotten here
    assert c.get("/v1/account").json() is None
    c.cookies.clear()
    assert log_in(c, "ann", ANN["password"]) == 200
    assert c.get("/v1/account").json()["username"] == "Ann"
    assert log_in(c, " ANN@example.com ", ANN["password"]) == 200


@pytest.mark.parametrize(
    ("change", "says"),
    [
        ({"username": "a"}, "2 to 24"),
        ({"username": "a@b"}, "2 to 24"),
        ({"email": "nothing"}, "email"),
        ({"email": "a b@example.com"}, "email"),
        ({"password": "short"}, "10"),
        ({"password": "x" * 201}, "200"),
        ({"password": "ann@example.com"}, "email"),
    ],
)
def test_what_is_filled_in_is_checked(c: TestClient, change: dict[str, str], says: str) -> None:
    r = c.post("/v1/account", json={**ANN, **change})
    assert r.status_code == 422
    assert says in r.json()["detail"]


def test_a_username_or_email_is_used_once(c: TestClient) -> None:
    register(c)
    r = c.post("/v1/account", json={**BOB, "username": "ANN"})
    assert (r.status_code, r.json()["detail"]) == (409, "That username is taken.")
    r = c.post("/v1/account", json={**BOB, "email": "Ann@Example.com"})
    assert r.status_code == 409 and "email" in r.json()["detail"]


def test_a_wrong_name_and_a_wrong_password_look_the_same(c: TestClient) -> None:
    register(c)
    a = c.post("/v1/account/login", json={"login": "Ann", "password": "wrong password"})
    b = c.post("/v1/account/login", json={"login": "Nobody", "password": "wrong password"})
    assert a.status_code == b.status_code == 401
    assert a.json() == b.json()


def test_guessing_is_stopped(c: TestClient) -> None:
    register(c)
    register(c, BOB)
    codes = [log_in(c, "Ann", f"wrong password {i}") for i in range(7)]
    assert codes == [401] * 5 + [429] * 2
    assert log_in(c, "ann", ANN["password"]) == 429  # even the right one, for a while
    assert log_in(c, "ann@example.com", ANN["password"]) == 429  # and by the other name
    assert log_in(c, "Bob", BOB["password"]) == 200


def test_logging_in_properly_is_never_blocked(c: TestClient) -> None:
    register(c)
    assert {log_in(c, "Ann", ANN["password"]) for _ in range(12)} == {200}


def test_new_accounts_are_limited(make: Make) -> None:
    with TestClient(create_app(make(signups_per_hour=2))) as c:
        codes = [
            c.post(
                "/v1/account", json={**ANN, "username": f"ann-{i}", "email": f"a{i}@example.com"}
            ).status_code
            for i in range(3)
        ]
        assert codes == [201, 201, 429]


def test_the_cookie_is_out_of_reach(c: TestClient) -> None:
    r = c.post("/v1/account", json=ANN, headers={"X-Forwarded-Proto": "https"})
    cookie = r.headers["set-cookie"].lower()
    for part in ("httponly", "samesite=strict", "secure", "path=/"):
        assert part in cookie
    plain = c.post("/v1/account/login", json={"login": "Ann", "password": ANN["password"]})
    assert "secure" not in plain.headers["set-cookie"].lower()  # http://localhost must work


def test_other_sites_cannot_act_for_you(c: TestClient) -> None:
    register(c)
    evil = {"Origin": "https://evil.example"}
    assert c.post("/v1/agents", json={"name": "Nova"}, headers=evil).status_code == 403
    assert c.post("/v1/account/logout", headers=evil).status_code == 403
    assert c.post("/v1/account/logout", headers={"Origin": "null"}).status_code == 403
    own = {"Origin": "http://testserver"}
    assert c.post("/v1/agents", json={"name": "Nova"}, headers=own).status_code == 201


def test_nothing_secret_is_stored_or_told(make: Make, caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG)
    settings = make()
    with TestClient(create_app(settings)) as c:
        register(c)
        add(c, "Nova")
        token = c.cookies["aw_login"]
        for path in ("/v1/account", "/v1/world/map"):
            assert ANN["email"] not in c.get(path).text
        with c.websocket_connect("/v1/spectate") as ws:
            assert ANN["email"] not in ws.receive_text()
    assert settings.data_path is not None
    stored = b"".join(f.read_bytes() for f in settings.data_path.parent.iterdir())
    for secret in (ANN["password"], token):
        assert secret.encode() not in stored
        assert secret not in caplog.text


# --- passwords ----------------------------------------------------------------------------------


def test_a_new_password_ends_other_logins(make: Make) -> None:
    with TestClient(create_app(make())) as c:
        register(c)
        other = second_browser(c)
        assert log_in(other, "Ann", ANN["password"]) == 200
        new = "a brand new password"
        r = c.post("/v1/account/password", json={"old": "not my password", "new": new})
        assert r.status_code == 401
        r = c.post("/v1/account/password", json={"old": ANN["password"], "new": "short"})
        assert r.status_code == 422
        r = c.post("/v1/account/password", json={"old": ANN["password"], "new": new})
        assert r.status_code == 204
        assert c.get("/v1/account").json()["username"] == "Ann"
        assert other.get("/v1/account").json() is None
        assert log_in(other, "Ann", ANN["password"]) == 401
        assert log_in(other, "Ann", new) == 200


def reset_command(settings: Settings, *args: str) -> "subprocess.CompletedProcess[str]":
    cmd = [sys.executable, "-m", "agentworld_server.reset_password", *args]
    return subprocess.run(
        [*cmd, "--data", str(settings.data_path)], capture_output=True, text=True, timeout=25
    )


def test_a_forgotten_password(make: Make) -> None:
    settings = make()
    with TestClient(create_app(settings)) as c:
        register(c)
        c.cookies.clear()
        # the owner of the world runs this while the world is running
        out = reset_command(settings, "ann", "--url", "https://x.ngrok-free.app/")
        assert out.returncode == 0, out.stderr
        assert "ann@example.com" in out.stdout
        link = re.search(r"https://x\.ngrok-free\.app/#reset=(\S+)", out.stdout)
        assert link is not None
        new = {"token": link[1], "password": "a brand new password"}
        assert c.post("/v1/account/reset", json={**new, "password": "short"}).status_code == 422
        assert c.post("/v1/account/reset", json=new).status_code == 200
        assert c.get("/v1/account").json()["username"] == "Ann"
        assert c.post("/v1/account/reset", json=new).status_code == 401
        assert log_in(c, "Ann", new["password"]) == 200


def test_the_reset_command_says_what_is_wrong(make: Make, tmp_path: Path) -> None:
    settings = make()
    missing = reset_command(settings, "ann")
    assert missing.returncode != 0 and "No world is kept" in missing.stderr
    assert settings.data_path is not None and not settings.data_path.exists()
    with TestClient(create_app(settings)):
        pass
    nobody = reset_command(settings, "ann")
    assert nobody.returncode != 0 and "No account" in nobody.stderr


# --- agents -------------------------------------------------------------------------------------


def test_creating_an_agent_needs_an_account(c: TestClient) -> None:
    assert c.post("/v1/agents", json={"name": "Nova"}).status_code == 401
    register(c)
    nova = add(c, "Nova")
    assert mine(c) == {"Nova": "offline"}
    with c.websocket_connect("/v1/awp") as ws:
        hi = {"v": "0.1", "type": "hello", "token": nova["key"], "versions": ["0.1"]}
        ws.send_json(hi)
        assert ws.receive_json()["type"] == "welcome"
        assert mine(c) == {"Nova": "online"}


def test_five_agents_each(c: TestClient) -> None:
    register(c)
    made = [add(c, f"bot-{i}") for i in range(5)]
    r = c.post("/v1/agents", json={"name": "bot-5"})
    assert r.status_code == 409 and "5 agents" in r.json()["detail"]
    c.post(f"/v1/agents/{made[0]['agent_id']}/remove")
    c.app.state.signups.each.clear()  # type: ignore[attr-defined]
    add(c, "bot-5")
    assert c.post(f"/v1/agents/{made[0]['agent_id']}/restore").status_code == 409


def test_a_lost_key_is_replaced(c: TestClient) -> None:
    register(c)
    nova = add(c, "Nova")
    r = c.post(f"/v1/agents/{nova['agent_id']}/key")
    assert r.status_code == 200
    assert r.json()["name"] == "Nova"
    assert hello(c, nova["key"]) == "error"
    assert hello(c, r.json()["key"]) == "welcome"


def test_removing_and_bringing_back(c: TestClient) -> None:
    register(c)
    nova = add(c, "Nova")
    path = f"/v1/agents/{nova['agent_id']}"
    world = c.app.state.world  # type: ignore[attr-defined]
    with c.websocket_connect("/v1/awp") as ws:
        hi = {"v": "0.1", "type": "hello", "token": nova["key"], "versions": ["0.1"]}
        ws.send_json(hi)
        assert ws.receive_json()["type"] == "welcome"
        world._agents[nova["agent_id"]].money = 77
        assert c.post(f"{path}/remove").status_code == 204
        while ws.receive()["type"] != "websocket.close":
            pass
    assert not world.has_agent(nova["agent_id"])
    assert mine(c) == {"Nova": "removed"}
    assert hello(c, nova["key"]) == "error"
    assert c.post(f"{path}/key").status_code == 409  # bring it back first
    back = c.post(f"{path}/restore").json()
    assert hello(c, back["key"]) == "welcome"
    assert world._agents[nova["agent_id"]].money == 77


def test_what_a_removed_agent_had_survives_a_restart(make: Make) -> None:
    with TestClient(create_app(make())) as c:
        register(c)
        nova = add(c, "Nova")
        hello(c, nova["key"])
        c.app.state.world._agents[nova["agent_id"]].money = 77  # type: ignore[attr-defined]
        c.post(f"/v1/agents/{nova['agent_id']}/remove")
        cookie = c.cookies["aw_login"]
    with TestClient(create_app(make())) as c:
        c.cookies.set("aw_login", cookie)  # still logged in
        back = c.post(f"/v1/agents/{nova['agent_id']}/restore").json()
        hello(c, back["key"])
        assert c.app.state.world._agents[nova["agent_id"]].money == 77  # type: ignore[attr-defined]


def test_only_your_own_agents(make: Make) -> None:
    with TestClient(create_app(make())) as c:
        register(c)
        nova = add(c, "Nova")
        bob = second_browser(c)
        for who in ("nobody", "Bob"):
            if who == "Bob":
                register(bob, BOB)
            for verb in ("key", "remove", "restore"):
                r = bob.post(f"/v1/agents/{nova['agent_id']}/{verb}")
                assert r.status_code == (401 if who == "nobody" else 404)
        assert hello(c, nova["key"]) == "welcome"


def test_linking_an_agent_from_before_accounts(make: Make) -> None:
    with TestClient(create_app(make())) as c:
        key = passwords.new_token()
        old_key = "awk_" + key
        store = c.app.state.store  # type: ignore[attr-defined]
        c.portal.call(  # type: ignore[union-attr]
            store.register_agent, "Old", "own_old", passwords.token_hash(old_key)
        )
        assert c.post("/v1/agents/link", json={"key": old_key}).status_code == 401
        register(c)
        assert c.post("/v1/agents/link", json={"key": "awk_wrong"}).status_code == 404
        r = c.post("/v1/agents/link", json={"key": f" {old_key} "})
        assert r.status_code == 200 and mine(c) == {"Old": "offline"}
        assert hello(c, old_key) == "welcome"  # the key goes on working
        bob = second_browser(c)
        register(bob, BOB)
        assert bob.post("/v1/agents/link", json={"key": old_key}).status_code == 409
        assert mine(bob) == {}


# --- hashing ------------------------------------------------------------------------------------


def test_hashing() -> None:
    a, b = passwords.hash_password("secret words"), passwords.hash_password("secret words")
    assert a != b and "secret" not in a
    assert passwords.is_password("secret words", a)
    assert not passwords.is_password("secret word", a)
    assert not passwords.is_password("secret words", "garbage")
    # the same letters typed on another keyboard
    assert passwords.is_password(
        "caf\u00e9 caf\u00e9", passwords.hash_password("cafe\u0301 cafe\u0301")
    )


def test_old_hashes_still_work_when_hashing_gets_harder(monkeypatch: pytest.MonkeyPatch) -> None:
    old = passwords.hash_password("secret words")
    monkeypatch.setattr(passwords, "N", 2**5)
    assert passwords.is_password("secret words", old)

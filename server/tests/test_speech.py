from typing import Any

import pytest

from agentworld_server.world.city import City
from agentworld_server.world.sim import Intent, TickResult, World, WorldEvent
from agentworld_server.world.speech import contains_url

A, B, FAR = "agt_A", "agt_B", "agt_FAR"
ALL = ["move", "stop", "look", "say", "emote", "interact", "build", "wait"]


def say(w: World, who: str, aid: str, text: str, **extra: Any) -> TickResult:
    w.submit(Intent(who, aid, "say", {"text": text, **extra}))
    return w.step()


def said(r: TickResult) -> WorldEvent:
    return [e for e in r.events if e.type == "said"][0]


@pytest.fixture
def world(tiny_city: City) -> World:
    w = World(tiny_city)
    w.spawn(A, "Wren", at="loc:a")  # (0,0)
    w.spawn(B, "Ilex", at="loc:b")  # (7,0)
    w.spawn(FAR, "Far", at="loc:island")  # (30,30)
    return w


def test_contains_url() -> None:
    for text in ("see https://x.io", "www.foo.org", "go to evil.com/now", "HTTP://A.B"):
        assert contains_url(text), text
    for text in ("I like coffee.", "3.5 metres", "Nice to meet you, Ilex!"):
        assert not contains_url(text), text


def test_say_heard_within_15m_outdoors(world: World) -> None:
    r = say(world, A, "s1", "hello")
    assert r.acks[0].status == "accepted"
    ev = said(r)
    assert {A, B} <= set(ev.audience) and FAR not in ev.audience
    assert ev.personal[B]["distance_m"] == 7.0
    assert ev.data["text"] == {"source": "agent", "text": "hello"}
    assert ev.data["name"] == "Wren" and ev.public


def test_say_indoors_heard_by_room_only(tiny_city: City) -> None:
    w = World(tiny_city)
    w.spawn("agt_in1", "In1", at="loc:room")  # (0,7) indoor
    w.spawn("agt_in2", "In2", at="loc:room")
    w.spawn(A, "Out", at="loc:a")  # (0,0) outdoors, 7 m away
    ev = said(say(w, "agt_in1", "s", "psst"))
    assert set(ev.audience) == {"agt_in1", "agt_in2"}


def test_say_to_and_reply_thread(world: World) -> None:
    first = said(say(world, A, "s1", "hi Ilex", to=B))
    assert first.data["to"] == B
    r = say(world, B, "s2", "hi Wren", to=A, reply_to=first.seq)
    assert r.acks[0].status == "accepted"
    assert said(r).data["reply_to"] == first.seq


def test_say_to_out_of_range(world: World) -> None:
    r = say(world, A, "s1", "hey", to=FAR)
    assert (r.acks[0].status, r.acks[0].code) == ("rejected", "OUT_OF_RANGE")
    assert r.events == []


def test_say_to_unknown(world: World) -> None:
    assert say(world, A, "s1", "hey", to="agt_nobody").acks[0].code == "UNKNOWN_TARGET"


def test_reply_to_unheard(world: World) -> None:
    far_line = said(say(world, FAR, "f1", "nobody hears me"))
    assert say(world, A, "s1", "re", reply_to=far_line.seq).acks[0].code == "INVALID_PARAMS"
    heard = said(say(world, B, "b1", "remember this"))
    for _ in range(610):
        world.step()
    assert say(world, A, "s2", "late", reply_to=heard.seq).acks[0].code == "INVALID_PARAMS"


def test_say_rate_limit(world: World) -> None:
    codes = [say(world, A, f"s{i}", "hi").acks[0].status for i in range(11)]
    assert codes == ["accepted"] * 10 + ["rejected"]
    assert say(world, A, "s11b", "hi").acks[0].code == "RATE_LIMITED"
    for _ in range(600):
        world.step()
    assert say(world, A, "s12", "hi again").acks[0].status == "accepted"


def test_say_rejects_urls_and_bad_length(world: World) -> None:
    assert say(world, A, "u", "visit www.spam.io").acks[0].code == "MODERATION_BLOCKED"
    assert say(world, A, "e", "").acks[0].code == "INVALID_PARAMS"
    assert say(world, A, "l", "x" * 501).acks[0].code == "INVALID_PARAMS"
    assert say(world, A, "ok", "x" * 500).acks[0].status == "accepted"


def test_observation_recent_speech(world: World) -> None:
    say(world, A, "s1", "hello Ilex", to=B)
    obs = world.observe(B)
    line = obs["recent_speech"][-1]
    assert line["from"] == {"id": A, "name": "Wren"}
    assert line["text"]["text"] == "hello Ilex" and line["to"] == B
    assert line["distance_m"] == 7.0 and line["age_s"] == 0.0
    talker = [n for n in obs["nearby_agents"] if n["id"] == A][0]
    assert talker["talking_to"] == B
    for _ in range(310):
        world.step()
    talker = [n for n in world.observe(B)["nearby_agents"] if n["id"] == A][0]
    assert talker["talking_to"] is None
    for _ in range(300):
        world.step()
    assert world.observe(B)["recent_speech"] == []  # older than 60 s


def test_recent_speech_capped_at_10(world: World) -> None:
    for i in range(6):
        say(world, A, f"a{i}", f"a{i}")
        say(world, B, f"b{i}", f"b{i}")
    lines = world.observe(B)["recent_speech"]
    assert len(lines) == 10
    assert lines[-1]["text"]["text"] == "b5"  # newest last


def test_capabilities_list(world: World) -> None:
    assert world.observe(A)["capabilities"]["actions"] == ALL

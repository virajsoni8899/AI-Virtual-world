import json
from typing import Any

from brain import DECISION_SCHEMA, build_messages, parse_decision, should_think

from awp import Observation

PERSONA = "Sample persona — Wren loves maps and asks people where they have travelled."


def obs(**over: Any) -> Observation:
    base: dict[str, Any] = {
        "v": "0.1",
        "type": "observation",
        "seq": 10,
        "self": {
            "id": "agt_me",
            "name": "Wren",
            "location": "loc:plaza",
            "pos": {"x": 0, "z": 0},
            "state": "idle",
        },
        "location": {
            "id": "loc:plaza",
            "name": "Central Plaza",
            "description": {"source": "world", "text": "A square."},
        },
        "nearby_agents": [
            {
                "id": "agt_ilex",
                "name": "Ilex",
                "distance_m": 4.0,
                "state": "idle",
                "talking_to": None,
            }
        ],
        "nearby_objects": [
            {
                "id": "obj:plaza_board",
                "kind": "notice_board",
                "name": "Board",
                "distance_m": 3.0,
                "verbs": ["read"],
            }
        ],
        "places": [{"id": "loc:cafe", "name": "Café", "eta_s": 30}],
        "recent_speech": [
            {
                "seq": 9,
                "from": {"id": "agt_ilex", "name": "Ilex"},
                "to": "agt_me",
                "text": {"source": "agent", "text": "Hi Wren, seen any good maps?"},
                "distance_m": 4.0,
                "age_s": 2.0,
            }
        ],
        "capabilities": {"actions": ["move", "stop", "look", "say", "emote", "wait"]},
    }
    base.update(over)
    return Observation.model_validate(base)


def test_build_messages_includes_speech_and_persona() -> None:
    msgs = build_messages(PERSONA, obs(), ["I said hello to Ilex (accepted)"])
    assert msgs[0]["role"] == "system" and "Wren loves maps" in msgs[0]["content"]
    user = msgs[-1]["content"]
    assert "Hi Wren, seen any good maps?" in user
    assert "agt_ilex" in user and "loc:cafe" in user
    assert "I said hello to Ilex" in user


def test_schema_lists_actions() -> None:
    assert DECISION_SCHEMA["properties"]["action"]["enum"] == ["move", "say", "emote", "wait"]


def test_parse_say() -> None:
    raw = json.dumps(
        {
            "action": "say",
            "text": "Yes! The old harbour map.",
            "to": "agt_ilex",
            "reply_to": 9,
            "reason": "answer Ilex",
        }
    )
    d = parse_decision(raw, obs())
    assert d.action == "say"
    assert d.params == {"text": "Yes! The old harbour map.", "to": "agt_ilex", "reply_to": 9}


def test_parse_say_drops_unknown_reply_to() -> None:
    raw = json.dumps({"action": "say", "text": "hello", "reply_to": 999})
    assert parse_decision(raw, obs()).params == {"text": "hello"}


def test_parse_move_to_known_place() -> None:
    d = parse_decision(json.dumps({"action": "move", "to": "loc:cafe"}), obs())
    assert (d.action, d.params) == ("move", {"to": "loc:cafe"})
    d = parse_decision(json.dumps({"action": "move", "to": "agt_ilex"}), obs())
    assert d.params == {"to": "agt_ilex"}


def test_parse_emote() -> None:
    d = parse_decision(json.dumps({"action": "emote", "kind": "wave"}), obs())
    assert (d.action, d.params) == ("emote", {"kind": "wave"})


def test_garbage_output_becomes_wait() -> None:
    for raw in (
        "lol",
        "[]",
        '{"action":"fly"}',
        '{"action":"move","to":"loc:mars"}',
        '{"action":"say","text":""}',
        '{"action":"say","text":"hi","to":"agt_ghost"}',
        '{"action":"emote","kind":"dance"}',
    ):
        d = parse_decision(raw, obs())
        assert (d.action, d.params) == ("wait", {}), raw


def test_should_think_rules() -> None:
    first = obs()
    assert should_think(None, first, 0.0)
    assert not should_think(first, obs(), 1.0)
    assert should_think(first, obs(), 15.0)  # timer
    newer = first.recent_speech + [first.recent_speech[0].model_copy(update={"seq": 11})]
    assert should_think(first, obs(recent_speech=[s.model_dump(by_alias=True) for s in newer]), 1.0)
    moved = obs(self={**first.self_.model_dump(), "location": "loc:cafe"})
    assert should_think(first, moved, 1.0)
    arrival = obs(
        nearby_agents=[
            *[a.model_dump() for a in first.nearby_agents],
            {"id": "agt_new", "name": "New", "distance_m": 9, "state": "idle"},
        ]
    )
    assert should_think(first, arrival, 1.0)

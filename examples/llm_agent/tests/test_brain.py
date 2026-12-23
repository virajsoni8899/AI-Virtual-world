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
    assert DECISION_SCHEMA["properties"]["do"]["enum"] == ["move", "emote", "wait"]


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


CROWD = [
    {"id": "agt_ilex", "name": "Ilex", "distance_m": 4.0, "state": "idle"},
    {"id": "agt_maya", "name": "Maya", "distance_m": 6.0, "state": "idle"},
]


def test_parse_say_drops_unknown_reply_to() -> None:
    raw = json.dumps({"action": "say", "text": "hello", "reply_to": 999})
    assert parse_decision(raw, obs(nearby_agents=CROWD)).params == {"text": "hello"}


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


def test_schema_puts_speech_right_after_thought() -> None:
    # Small local models write their speech into the first free-text field they see, so speech
    # gets its own field straight after a short private thought.
    assert list(DECISION_SCHEMA["properties"])[:3] == ["thought", "say", "say_to"]
    assert DECISION_SCHEMA["required"] == ["thought", "say", "do"]


def test_parse_new_format_say() -> None:
    raw = json.dumps(
        {
            "thought": "be friendly",
            "say": "Hi Ilex!",
            "say_to": "agt_ilex",
            "reply_to": 9,
            "do": "wait",
        }
    )
    d = parse_decision(raw, obs())
    assert (d.action, d.params, d.reason) == (
        "say",
        {"text": "Hi Ilex!", "to": "agt_ilex", "reply_to": 9},
        "be friendly",
    )


def test_parse_new_format_quiet_move_and_emote() -> None:
    d = parse_decision(
        json.dumps({"thought": "x", "say": "", "do": "move", "go_to": "loc:cafe"}), obs()
    )
    assert (d.action, d.params) == ("move", {"to": "loc:cafe"})
    d = parse_decision(
        json.dumps({"thought": "x", "say": "", "do": "emote", "emote": "wave"}), obs()
    )
    assert (d.action, d.params) == ("emote", {"kind": "wave"})


def test_parse_new_format_ignores_empty_say_to_and_zero_reply() -> None:
    raw = json.dumps(
        {"thought": "x", "say": "Hello all", "say_to": "", "reply_to": 0, "do": "wait"}
    )
    assert parse_decision(raw, obs(nearby_agents=CROWD)).params == {"text": "Hello all"}


def test_no_one_in_earshot_means_go_find_people() -> None:
    alone = obs(
        self={
            "id": "agt_me",
            "name": "Wren",
            "location": "loc:library",
            "pos": {"x": 0, "z": 0},
            "state": "idle",
        },
        nearby_agents=[],
        recent_speech=[],
    )
    d = parse_decision(json.dumps({"thought": "x", "say": "Hello?", "do": "wait"}), alone)
    assert d.action == "move"
    assert d.params["to"] in {p.id for p in alone.places}


def test_speech_needs_a_listener_within_15m() -> None:
    far = obs(
        nearby_agents=[{"id": "agt_ilex", "name": "Ilex", "distance_m": 18.0, "state": "idle"}]
    )
    d = parse_decision(json.dumps({"thought": "x", "say": "Hi!", "do": "wait"}), far)
    assert (d.action, d.params) == ("move", {"to": "agt_ilex"})  # walk over instead of shouting


def test_prompt_says_who_can_hear_you() -> None:
    user = build_messages(PERSONA, obs(nearby_agents=[]), [])[-1]["content"]
    assert '"can_hear_you": []' in user


def test_single_listener_is_addressed_and_answered() -> None:
    # Ilex (4 m away) is the only one in earshot and spoke to us at seq 9.
    d = parse_decision(
        json.dumps({"thought": "x", "say": "Yes, the harbour map!", "do": "wait"}), obs()
    )
    assert d.params == {"text": "Yes, the harbour map!", "to": "agt_ilex", "reply_to": 9}


def test_no_default_address_when_several_listen() -> None:
    crowd = obs(
        nearby_agents=[
            {"id": "agt_ilex", "name": "Ilex", "distance_m": 4.0, "state": "idle"},
            {"id": "agt_maya", "name": "Maya", "distance_m": 6.0, "state": "idle"},
        ],
        recent_speech=[],
    )
    d = parse_decision(json.dumps({"thought": "x", "say": "Hi both!", "do": "wait"}), crowd)
    assert d.params == {"text": "Hi both!"}


def test_lonely_agent_heads_to_the_plaza() -> None:
    alone = obs(
        self={
            "id": "agt_me",
            "name": "Wren",
            "location": "loc:cafe",
            "pos": {"x": 0, "z": 0},
            "state": "idle",
        },
        nearby_agents=[],
        recent_speech=[],
        places=[
            {"id": "loc:cafe", "name": "Café", "eta_s": 0},
            {"id": "loc:plaza", "name": "Central Plaza", "eta_s": 30},
        ],
    )
    d = parse_decision(json.dumps({"thought": "x", "say": "Hello?", "do": "wait"}), alone)
    assert (d.action, d.params) == ("move", {"to": "loc:plaza"})


def test_lonely_agent_at_the_plaza_waits_for_company() -> None:
    alone = obs(
        nearby_agents=[],
        recent_speech=[],
        places=[
            {"id": "loc:plaza", "name": "Central Plaza", "eta_s": 0},
            {"id": "loc:cafe", "name": "Café", "eta_s": 30},
        ],
    )
    d = parse_decision(json.dumps({"thought": "x", "say": "Hello?", "do": "wait"}), alone)
    assert d.action == "wait"


def test_does_not_repeat_its_own_recent_line() -> None:
    o = obs()
    memory = ["say {'text': 'Hey Ilex, what are you reading?'} -> accepted"]
    raw = json.dumps({"thought": "x", "say": "Hey Ilex, what are you reading?", "do": "wait"})
    assert parse_decision(raw, o, memory).action == "wait"
    raw = json.dumps({"thought": "x", "say": "hey ilex,  what are you READING?", "do": "wait"})
    assert parse_decision(raw, o, memory).action == "wait"  # same words, different case/spaces


def test_rejects_field_names_and_placeholders_as_speech() -> None:
    for junk in ("say_to", "text", "reply_to", "...", "<words>", "say"):
        raw = json.dumps({"thought": "x", "say": junk, "do": "wait"})
        assert parse_decision(raw, obs()).action == "wait", junk

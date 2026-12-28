import json
from typing import Any

from brain import (
    DECISION_SCHEMA,
    Decision,
    build_messages,
    decision_schema,
    parse_decision,
    should_think,
)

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
    assert "Ilex" in user and "Café" in user
    assert "agt_" not in user and "loc:" not in user  # ids are long and slow to read
    assert "I said hello to Ilex" in user


def me(location: str | None = "loc:plaza", **over: Any) -> dict[str, Any]:
    needs = {"food": 20, "energy": 90, "fun": 60, "social": 90, **over.pop("needs", {})}
    return {
        "id": "agt_me",
        "name": "Wren",
        "location": location,
        "pos": {"x": 0, "z": 0},
        "state": "idle",
        "home": "home:1",
        "needs": needs,
        **over,
    }


TOWN = [
    {"id": "loc:market", "name": "Market Hall", "eta_s": 60, "verbs": ["eat"]},
    {"id": "loc:cafe", "name": "Café", "eta_s": 30, "verbs": ["eat"]},
    {"id": "loc:park", "name": "Park", "eta_s": 40, "verbs": ["relax"]},
    {"id": "home:1", "name": "Your home", "eta_s": 80, "verbs": ["sleep"]},
]
CAFE = {
    "id": "loc:cafe",
    "name": "Café",
    "description": {"source": "world", "text": "Cosy."},
    "verbs": ["eat"],
}
DUTY = {"text": "Walk your round.", "next": "loc:park"}


def choices(o: Observation) -> list[str]:
    options: list[str] = decision_schema(o)["properties"]["do"]["enum"]
    return options


def test_choices_are_what_makes_sense_right_now() -> None:
    assert choices(obs()) == ["move", "emote", "wait"]
    # hungry and a bit bored, but wide awake: no point offering sleep
    assert choices(obs(self=me(), places=TOWN)) == ["eat", "relax", "move", "emote", "wait"]
    on_duty = me(role="police", duty=DUTY, needs={"food": 90, "fun": 90})
    assert choices(obs(self=on_duty, places=TOWN)) == ["patrol", "move", "emote", "wait"]


def test_an_exhausted_or_starving_officer_takes_a_break_first() -> None:
    starving = me(role="police", duty=DUTY, needs={"food": 20, "fun": 50})
    assert choices(obs(self=starving, places=TOWN)) == ["eat", "relax", "move", "emote", "wait"]
    bored = me(role="police", duty=DUTY, needs={"food": 90, "fun": 10})
    assert "patrol" in choices(obs(self=bored, places=TOWN))  # boredom is no excuse


def test_nearly_empty_leaves_only_eating_or_sleeping() -> None:
    assert choices(obs(self=me(needs={"food": 5, "energy": 40}), places=TOWN)) == ["eat"]
    both = me(needs={"food": 8, "energy": 3})
    assert choices(obs(self=both, places=TOWN)) == ["sleep", "eat"]


def test_talking_to_nobody_turns_into_the_most_pressing_thing() -> None:
    raw = json.dumps({"thought": "", "say": "Anyone here?", "do": "wait"})
    alone = parse_decision(raw, obs(self=me(), places=TOWN, nearby_agents=[]))
    assert (alone.action, alone.params, alone.then) == ("move", {"to": "loc:cafe"}, "eat")


def test_prompt_says_how_the_agent_feels() -> None:
    user = json.loads(build_messages(PERSONA, obs(self=me(), places=TOWN), [])[-1]["content"])
    assert user["you"]["feeling"] == "very hungry"
    assert user["places"]["Café"] == "eat, 30 s walk"
    fine = me(needs={"food": 90, "fun": 90})
    user = json.loads(build_messages(PERSONA, obs(self=fine, places=TOWN), [])[-1]["content"])
    assert user["you"]["feeling"] == "fine"


def test_eating_here_or_walking_to_the_nearest_food() -> None:
    raw = json.dumps({"thought": "food!", "say": "", "do": "eat"})
    here = parse_decision(raw, obs(self=me("loc:cafe"), location=CAFE, places=TOWN))
    assert (here.action, here.params, here.then) == ("interact", {"verb": "eat"}, None)
    away = parse_decision(raw, obs(self=me(), places=TOWN))
    assert (away.action, away.params, away.then) == ("move", {"to": "loc:cafe"}, "eat")
    assert parse_decision(raw, obs(self=me(), places=[])).action == "wait"


def test_can_say_where_it_is_going_and_go() -> None:
    raw = json.dumps({"thought": "", "say": "I'm starving, off to the café!", "do": "eat"})
    d = parse_decision(raw, obs(self=me(), places=TOWN))
    assert d.action == "say" and d.follow is not None
    assert (d.follow.action, d.follow.params, d.follow.then) == ("move", {"to": "loc:cafe"}, "eat")
    # small models fill in "move" by habit while chatting; that must not end a conversation
    raw = json.dumps({"thought": "", "say": "Hi Ilex!", "do": "move", "go_to": "loc:park"})
    assert parse_decision(raw, obs(self=me(), places=TOWN)).follow is None


def test_a_choice_that_was_not_offered_is_ignored() -> None:
    raw = json.dumps({"thought": "", "say": "", "do": "sleep"})
    assert parse_decision(raw, obs(self=me(), places=TOWN)).action == "wait"


def test_patrol_walks_to_the_next_stop() -> None:
    raw = json.dumps({"thought": "", "say": "", "do": "patrol"})
    d = parse_decision(raw, obs(self=me(role="police", duty=DUTY, needs={"food": 90}), places=TOWN))
    assert (d.action, d.params) == ("move", {"to": "loc:park"})
    assert parse_decision(raw, obs(self=me(), places=TOWN)).action == "wait"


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


PRICED = [{**p, "price": 8} if "eat" in p["verbs"] else p for p in TOWN] + [
    {"id": "loc:mall", "name": "City Mall", "eta_s": 40, "verbs": ["work"]},
    {"id": "loc:factory", "name": "Factory", "eta_s": 200, "verbs": ["work"]},
]


def job(place: str, pay: int, shift_s: int, open_: int = 1) -> dict[str, Any]:
    title = f"{place} job"
    return {
        "id": f"job:{place}",
        "title": title,
        "place": place,
        "pay": pay,
        "shift_s": shift_s,
        "open": open_,
    }


JOBS = [job("loc:mall", 11, 60), job("loc:factory", 20, 100), job("loc:park", 99, 10, open_=0)]


def town(needs: dict[str, int] | None = None, money: int = 50, **over: Any) -> Observation:
    fine = {"food": 90, "energy": 90, "fun": 90, "social": 90}
    self_ = me(needs={**fine, **(needs or {})}, money=money)
    return obs(self=self_, **{"places": PRICED, "jobs": JOBS, **over})


def test_work_is_offered_and_comes_first_when_short_of_money() -> None:
    assert choices(town({"fun": 50})) == ["relax", "work", "move", "emote", "wait"]
    assert choices(town({"fun": 50}, money=10)) == ["work", "relax", "move", "emote", "wait"]
    assert "work" not in choices(town({"energy": 20}))  # too tired
    assert "work" not in choices(town(jobs=[job("loc:mall", 11, 60, open_=0)]))


def test_no_meal_without_money_so_a_starving_agent_works() -> None:
    assert "eat" not in choices(town({"food": 40}, money=3))
    assert choices(town({"food": 5}, money=3)) == ["work"]
    assert choices(town({"food": 5}, money=8)) == ["eat"]


def test_goes_to_the_job_that_pays_best_for_the_time() -> None:
    raw = {"thought": "", "say": "", "do": "work"}
    d = parse_decision(json.dumps(raw), town())
    assert (d.action, d.params, d.then) == ("move", {"to": "loc:mall"}, "work")
    d = parse_decision(json.dumps({**raw, "go_to": "loc:factory"}), town())  # its own preference
    assert d.params == {"to": "loc:factory"}
    d = parse_decision(json.dumps({**raw, "go_to": "loc:park"}), town())  # no opening there
    assert d.params == {"to": "loc:mall"}


def test_prompt_shows_purse_and_open_jobs() -> None:
    user = json.loads(build_messages(PERSONA, town(money=5), [])[-1]["content"])
    assert user["you"]["coins"] == 5 and "short of money" in user["you"]["feeling"]
    assert list(user["jobs"]) == ["City Mall", "Factory"]
    tired = json.loads(build_messages(PERSONA, town({"energy": 20}), [])[-1]["content"])
    assert "jobs" not in tired  # nothing to choose from right now


LAND = {
    "plots": ["loc:plot_a", "loc:plot_b"],
    "street_at": "loc:townhall",
    "costs": {"garden": 20, "cafe": 64, "street": 44},
}
WITH_LAND = [
    *PRICED,
    {"id": "loc:plot_a", "name": "Empty Plot A", "eta_s": 90, "verbs": []},
    {"id": "loc:plot_b", "name": "Empty Plot B", "eta_s": 70, "verbs": []},
    {"id": "loc:townhall", "name": "Town Hall", "eta_s": 50, "verbs": []},
]


def land(money: int, **over: Any) -> Observation:
    return town(money=money, places=WITH_LAND, **{"building": LAND, **over})


def test_building_is_offered_when_there_is_money_left_for_a_meal() -> None:
    assert not [c for c in choices(land(27)) if c.startswith("build_")]
    assert [c for c in choices(land(28)) if c.startswith("build_")] == ["build_garden"]
    assert "build_cafe" in choices(land(100)) and "build_street" in choices(land(100))
    busy = land(100, building={**LAND, "yours": "loc:plot_a"})
    assert not [c for c in choices(busy) if c.startswith("build_")]
    assert "build_garden" not in choices(land(100, building={**LAND, "plots": []}))


def test_walks_to_the_nearest_plot_and_builds_there() -> None:
    raw = {"thought": "", "say": "", "do": "build_cafe", "name_it": "Maya's Corner"}
    d = parse_decision(json.dumps(raw), land(100))
    assert (d.action, d.params) == ("move", {"to": "loc:plot_b"})
    assert isinstance(d.then, Decision)
    assert (d.then.action, d.then.params) == ("build", {"kind": "cafe", "name": "Maya's Corner"})
    d = parse_decision(json.dumps({**raw, "do": "build_street"}), land(100))
    assert d.params == {"to": "loc:townhall"}
    assert isinstance(d.then, Decision) and d.then.params == {"kind": "street"}


def test_a_useless_name_is_left_to_the_world() -> None:
    for bad in ("", "name_it", "see www.x.com", "x" * 60):
        raw = {"thought": "", "say": "", "do": "build_cafe", "name_it": bad}
        d = parse_decision(json.dumps(raw), land(100))
        assert isinstance(d.then, Decision) and d.then.params == {"kind": "cafe"}, bad


def test_works_on_its_own_site_before_other_jobs() -> None:
    jobs = [*JOBS, job("loc:plot_a", 12, 60, open_=2)]
    o = land(100, jobs=jobs, building={**LAND, "yours": "loc:plot_a"})
    d = parse_decision(json.dumps({"thought": "", "say": "", "do": "work"}), o)
    assert d.params == {"to": "loc:plot_a"}
    user = json.loads(build_messages(PERSONA, o, [])[-1]["content"])
    assert user["you"]["being_built_for_you_at"] == next(
        p["name"] for p in WITH_LAND if p["id"] == "loc:plot_a"
    )


def lonely(social: int = 20, at: str = "loc:park", **over: Any) -> Observation:
    fine = {"food": 90, "energy": 90, "fun": 90, "social": social}
    plaza = {"id": "loc:plaza", "name": "Central Plaza", "eta_s": 40, "verbs": []}
    place = {"id": at, "name": "Here", "description": {"source": "world", "text": ""}}
    return obs(
        self=me(needs=fine, money=50, location=at),
        **{"nearby_agents": [], "places": [plaza], "location": place, **over},
    )


def test_a_lonely_agent_can_go_and_find_company() -> None:
    o = lonely()
    assert choices(o)[0] == "find_company"
    d = parse_decision(json.dumps({"thought": "", "say": "", "do": "find_company"}), o)
    assert (d.action, d.params) == ("move", {"to": "loc:plaza"})
    # speaking to nobody means the same thing
    d = parse_decision(json.dumps({"thought": "", "say": "Hello?", "do": "wait"}), o)
    assert (d.action, d.params) == ("move", {"to": "loc:plaza"})
    assert "find_company" not in choices(lonely(social=90))


def test_walks_up_to_someone_in_sight_and_stays_when_there_is_company() -> None:
    far = {"id": "agt_x", "name": "Maya", "distance_m": 18, "state": "idle"}
    o = lonely(nearby_agents=[far])
    d = parse_decision(json.dumps({"thought": "", "say": "", "do": "find_company"}), o)
    assert d.params == {"to": "agt_x"}
    assert "find_company" not in choices(lonely(nearby_agents=[{**far, "distance_m": 4}]))


def test_waits_at_the_plaza_for_company() -> None:
    jobs = [job("loc:park", 10, 60, open_=1)]
    park = {"id": "loc:park", "name": "Park", "eta_s": 40, "verbs": []}
    o = lonely(at="loc:plaza", places=[park], jobs=jobs)
    assert "find_company" not in choices(o)
    d = parse_decision(json.dumps({"thought": "", "say": "Hello?", "do": "wait"}), o)
    assert d.action == "wait"  # not off to work the moment nobody answers


def two_people(**over: Any) -> Observation:
    near = [
        {"id": "agt_maya", "name": "maya", "distance_m": 4, "state": "idle"},
        {"id": "agt_ilex", "name": "ilex", "distance_m": 5, "state": "idle"},
    ]
    return obs(nearby_agents=near, **over)


def test_saying_a_name_addresses_that_person() -> None:
    def to(text: str) -> object:
        raw = json.dumps({"thought": "", "say": text, "do": "wait"})
        return parse_decision(raw, two_people()).params.get("to")

    assert to("Hey Ilex, want to meet at the café?") == "agt_ilex"
    assert to("Hello everyone!") is None
    assert to("Maya, have you met Ilex?") is None  # not clear who is meant


def test_does_not_walk_off_after_opening_a_conversation() -> None:
    raw = json.dumps({"say": "Hi Maya, how are you?", "say_to": "Maya", "do": "relax"})
    o = two_people(self=me(needs={"food": 80, "fun": 10}, money=50), places=TOWN)
    d = parse_decision(raw, o)
    assert d.action == "say" and d.follow is None
    starving = two_people(self=me(needs={"food": 2}, money=50), places=TOWN)
    d = parse_decision(json.dumps({"say": "Hi Maya!", "say_to": "Maya", "do": "eat"}), starving)
    assert d.action == "say" and d.follow is not None


def test_does_not_start_again_with_someone_it_just_said_goodbye_to() -> None:
    o = two_people(self=me("loc:park", needs={"food": 90}, money=50), places=TOWN)
    assert decision_schema(o, parted={"maya"})["properties"]["say_to"]["enum"] == ["", "ilex"]
    done = decision_schema(o, parted={"maya", "ilex"})
    assert "say" not in done["properties"]
    assert "wait" not in done["properties"]["do"]["enum"]  # nothing keeps it here


def test_names_in_the_answer_become_ids() -> None:
    raw = {"thought": "", "say": "Hello there!", "say_to": "Ilex", "do": "wait"}
    assert parse_decision(json.dumps(raw), obs()).params["to"] == "agt_ilex"
    walk = {"thought": "", "do": "move"}
    for said, meant in {"Café": "loc:cafe", "café": "loc:cafe", "ilex": "agt_ilex"}.items():
        d = parse_decision(json.dumps({**walk, "go_to": said}), obs())
        assert d.params == {"to": meant}
    assert parse_decision(json.dumps({**walk, "go_to": "Atlantis"}), obs()).action == "wait"


def test_two_things_with_the_same_name_stay_apart() -> None:
    bench = {"kind": "bench", "name": "Bench", "distance_m": 3.0, "verbs": []}
    o = obs(nearby_objects=[{**bench, "id": "obj:b1"}, {**bench, "id": "obj:b2"}])
    choices_ = decision_schema(o)["properties"]["go_to"]["enum"]
    assert "Bench" in choices_ and "obj:b2" in choices_ and len(choices_) == len(set(choices_))
    d = parse_decision(json.dumps({"thought": "", "do": "move", "go_to": "obj:b2"}), o)
    assert d.params == {"to": "obj:b2"}


def test_only_asks_for_what_can_be_used() -> None:
    near = decision_schema(obs())["properties"]
    assert near["say_to"]["enum"] == ["", "Ilex"]
    alone = decision_schema(obs(nearby_agents=[]))
    assert "say" not in alone["properties"] and "say" not in alone["required"]
    starving = decision_schema(obs(self=me(needs={"food": 5}), places=TOWN))["properties"]
    assert "go_to" not in starving and "emote" not in starving


def test_reminds_the_agent_of_its_own_words() -> None:
    notes = [
        """say {'text': "I'm off to the park.", 'to': 'agt_gone'} -> accepted""",
        "say {'text': 'Nobody heard this.'} -> rejected: OUT_OF_RANGE",
        "move {'to': 'loc:cafe'} -> accepted",
    ]
    text = build_messages(PERSONA, obs(), notes)[-1]["content"]
    told = json.loads(text)
    assert told["you_said"] == ["I'm off to the park."]
    assert told["your_recent_actions"] == ["move {'to': 'Café'} -> accepted"]
    assert "agt_" not in text


def test_does_not_parrot_what_was_just_said() -> None:
    line = "Hey Wren, how's your day going? I've been sitting here watching the city go by."
    heard = [
        {
            "seq": 9,
            "from": {"id": "agt_ilex", "name": "Ilex"},
            "to": "agt_me",
            "text": {"source": "agent", "text": line},
            "distance_m": 4.0,
            "age_s": 2.0,
        }
    ]

    def says(text: str, notes: list[str] | None = None) -> Decision:
        raw = {"say": text, "say_to": "Ilex", "do": "wait"}
        return parse_decision(json.dumps(raw), obs(recent_speech=heard), notes)

    # the same words with another name are the same words
    assert says("Hey Ilex, how's your day going?").action == "wait"
    mixed = says("Hey Ilex, how's your day going? I found an old map of the harbour!")
    assert mixed.params["text"] == "I found an old map of the harbour!"
    mine = ["say {'text': 'I found an old map of the harbour!', 'to': 'agt_ilex'} -> accepted"]
    assert says("I found an old map of the harbour! Want to see it?", mine).params["text"] == (
        "Want to see it?"
    )
    assert says("Yes, see you there!").params["text"] == "Yes, see you there!"


def test_nobody_stands_around_alone() -> None:
    alone = decision_schema(obs(nearby_agents=[], self=me("loc:park"), places=TOWN))
    assert "move" in alone["properties"]["do"]["enum"]
    assert not {"wait", "emote"} & set(alone["properties"]["do"]["enum"])
    # and a walk has a destination
    assert "go_to" in alone["required"] and "" not in alone["properties"]["go_to"]["enum"]
    plaza = decision_schema(town(nearby_agents=[]))  # people pass through here: waiting is fine
    assert "wait" in plaza["properties"]["do"]["enum"]
    assert "wait" in choices(town())  # so it is in company

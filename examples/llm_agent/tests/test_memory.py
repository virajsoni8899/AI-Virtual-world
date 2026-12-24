import json
from pathlib import Path
from typing import Any

import pytest
from brain import build_messages, decision_schema, parse_decision
from memory import GRACE_S, Memory

from awp import Observation

T = 1_000_000.0  # some moment, in seconds
CAFE, PARK = "loc:cafe", "loc:park"
PLACES = {CAFE: "Café", PARK: "Park", "loc:townhall": "Town Hall", "loc:market": "Market Hall"}


def seen(me: str, at: str = "loc:plaza", near: tuple[str, ...] = (), walk_s: int = 60) -> Any:
    names = {"loc:plaza": "Central Plaza", **PLACES}
    return Observation.model_validate(
        {
            "seq": 1,
            "self": {
                "id": f"agt_{me}",
                "name": me,
                "location": at,
                "pos": {"x": 0, "z": 0},
                "state": "idle",
                "money": 20,
            },
            "location": {
                "id": at,
                "name": names[at],
                "description": {"source": "world", "text": ""},
            },
            "nearby_agents": [
                {"id": f"agt_{n}", "name": n, "distance_m": 2, "state": "idle"} for n in near
            ],
            "nearby_objects": [],
            "places": [{"id": i, "name": n, "eta_s": walk_s} for i, n in names.items() if i != at],
            "recent_speech": [],
            "capabilities": {"actions": []},
        }
    )


def pair() -> tuple[Memory, Memory]:
    maya, theo = Memory("maya"), Memory("theo")
    maya.see(seen("maya", near=("theo",)), T)
    theo.see(seen("theo", near=("maya",)), T)
    return maya, theo


def talk(both: tuple[Memory, Memory], speaker: str, text: str, now: float = T) -> None:
    listener = "theo" if speaker == "maya" else "maya"
    for m in both:
        m.said(speaker, listener, text, "loc:plaza", now)


def test_remembers_who_it_met_and_what_was_said() -> None:
    both = pair()
    talk(both, "maya", "I am looking for a book about bridges.")
    talk(both, "theo", "I like bridges too!", T + 5)
    about = both[1].about("maya", T + 7200)
    assert about["times_met"] == 1
    assert about["last_met"] == "2 h ago"
    assert "maya: I am looking for a book about bridges." in about["you_talked"]
    talk(both, "maya", "Hello again.", T + 7200)
    assert both[1].about("maya", T + 7201)["times_met"] == 2
    assert both[1].about("wren", T) == {"times_met": 0}


def test_two_people_who_agree_remember_the_same_meeting() -> None:
    both = pair()
    talk(both, "maya", "Want to meet at the cafe in 5 minutes?")
    assert both[1].invited(T + 1) == ["maya asks you to meet at Café. Answer yes or no."]
    assert both[0].invited(T + 1) == []  # it was maya who asked
    assert not both[0].promises and not both[1].promises
    talk(both, "theo", "Sure, sounds good!", T + 10)
    for m, other in zip(both, ("theo", "maya"), strict=True):
        assert [(p.who, p.place, p.due) for p in m.promises] == [(other, CAFE, T + 310)]
        assert m.promised(T + 10) == [f"meet {other} at Café in 5 min"]


@pytest.mark.parametrize(
    ("ask", "answer"),
    [
        ("Want to meet at the Café?", "Sorry, I can't right now."),
        ("Want to meet at the Café?", "What do you do for work?"),
        ("The Café was busy this morning.", "Yes, it was!"),  # no invitation
        ("Want to meet up somewhere?", "Sure!"),  # no place
        ("Want to meet at the hall?", "Sure!"),  # there are two halls
        ("Let's meet at the Café tomorrow.", "Sure!"),  # further off than agents plan
        ("Want to meet at the Central Plaza?", "Sure!"),  # they are both there already
    ],
)
def test_no_promise_without_a_clear_plan_and_a_clear_yes(ask: str, answer: str) -> None:
    both = pair()
    talk(both, "maya", ask)
    talk(both, "theo", answer, T + 5)
    assert not both[0].promises and not both[1].promises


def test_another_suggestion_is_not_a_yes() -> None:
    both = pair()
    talk(both, "maya", "Want to meet at the Café?")
    talk(both, "theo", "Let's go to the park instead?", T + 5)
    assert not both[0].promises
    talk(both, "maya", "Great idea, see you there!", T + 10)
    assert [p.place for p in both[0].promises] == [PARK] == [p.place for p in both[1].promises]


def test_an_old_question_cannot_be_answered_any_more() -> None:
    both = pair()
    talk(both, "maya", "Want to meet at the Café?")
    talk(both, "theo", "Yes!", T + 600)
    assert not both[0].promises


def agreed() -> Memory:
    both = pair()
    talk(both, "maya", "Want to meet at the Café in 5 minutes?")
    talk(both, "theo", "Yes!")
    return both[1]  # theo, due at T + 300


def test_a_kept_promise_is_remembered() -> None:
    m = agreed()
    assert m.see(seen("theo", CAFE), T + 250) == []  # there, but alone
    assert m.see(seen("theo", CAFE, ("maya",)), T + 320) == ["met maya at Café as promised"]
    assert m.promises == []
    assert m.about("maya", T + 330)["promises"] == "1 kept"


def test_missing_it_and_being_stood_up_are_not_the_same() -> None:
    m = agreed()
    late = T + 300 + GRACE_S + 1
    assert m.see(seen("theo"), late) == ["missed meeting maya at Café"]
    assert m.about("maya", late)["promises"] == "you missed 1"
    m = agreed()
    m.see(seen("theo", CAFE), T + 300)
    assert m.see(seen("theo", CAFE), late) == ["maya did not come to Café"]
    assert m.about("maya", late)["promises"] == "maya did not come 1 time"


def test_when_it_is_time_to_go_the_agent_must_decide() -> None:
    m = agreed()
    o = seen("theo")
    assert m.meeting(o, T + 100) is None  # 60 s walk, due in 200 s: no hurry
    go = m.meeting(o, T + 220)
    assert go is not None and go.time_to_go
    do = decision_schema(o, go)["properties"]["do"]["enum"]
    assert do == ["keep_promise", "break_promise"]
    raw = json.dumps({"thought": "", "say": "", "do": "keep_promise"})
    d = parse_decision(raw, o, meeting=go)
    assert (d.action, d.params) == ("move", {"to": CAFE})
    raw = json.dumps({"thought": "", "say": "", "do": "break_promise"})
    assert parse_decision(raw, o, meeting=go).action == "break_promise"
    m.break_off(go, T + 220)
    assert m.promises == []
    assert m.about("maya", T + 221)["promises"] == "you missed 1"


def test_waits_there_instead_of_wandering_off() -> None:
    m = agreed()
    o = seen("theo", CAFE)
    here = m.meeting(o, T + 290)
    assert here is not None and not here.time_to_go
    assert decision_schema(o, here)["properties"]["do"]["enum"] == ["emote", "wait"]
    raw = json.dumps({"thought": "", "say": "Anyone here?", "do": "wait"})
    assert parse_decision(raw, o, meeting=here).action == "wait"


def test_starving_comes_before_a_promise() -> None:
    m = agreed()
    o = seen("theo")
    o.self_.needs = {"food": 5}
    o.places[0].verbs, o.places[0].price = ["eat"], 8
    assert decision_schema(o, m.meeting(o, T + 250))["properties"]["do"]["enum"] == ["eat"]


def test_the_model_is_told_what_it_remembers() -> None:
    m = agreed()
    o = seen("theo", near=("maya",))
    told = json.loads(build_messages("P", o, [], m.recall(o, T + 10))[-1]["content"])
    assert told["your_promises"] == ["meet maya at Café in 5 min"]
    assert told["you_remember"]["maya"]["times_met"] == 1
    assert "you_remember" not in json.loads(build_messages("P", o, [])[-1]["content"])


def test_memory_survives_a_restart(tmp_path: Path) -> None:
    path = tmp_path / "deep" / "theo.json"
    m = agreed()
    m.built("Theo's House", T)
    m.save(path)
    again = Memory.load("theo", path, T + 20)
    assert again.about("maya", T + 20) == m.about("maya", T + 20)
    assert again.promised(T + 20) == m.promised(T + 20)
    assert again.recall(seen("theo"), T + 20)["you_had_built"] == ["Theo's House"]
    # Everyone was switched off when it was due: nobody broke a promise.
    later = Memory.load("theo", path, T + 90_000)
    assert later.promises == []
    assert "promises" not in later.about("maya", T + 90_000)


@pytest.mark.parametrize("text", ["{not json", "[]", '{"people": {"maya": 3}}'])
def test_a_damaged_file_is_put_aside_not_overwritten(tmp_path: Path, text: str) -> None:
    path = tmp_path / "theo.json"
    path.write_text(text, encoding="utf-8")
    assert Memory.load("theo", path, T).about("maya", T) == {"times_met": 0}
    assert (tmp_path / "theo.json.damaged").read_text(encoding="utf-8") == text


def test_memory_stays_small() -> None:
    m = Memory("theo")
    for k in range(300):
        m.said(f"visitor{k}", "theo", "word " * 100, "loc:plaza", T + k)
        m.said("maya", "theo", f"line {k}", "loc:plaza", T + k)
    assert len(m.people) <= 100
    assert len(m.about("maya", T + 300)["you_talked"]) <= 6
    assert all(len(line) < 200 for p in m.people.values() for line in p.lines)


def test_both_stay_until_an_invitation_is_answered() -> None:
    both = pair()
    maya, theo = both
    talk(both, "maya", "Want to meet at the cafe in 5 minutes?")
    assert maya.settling(seen("maya", near=("theo",)), T + 20)
    assert theo.settling(seen("theo", near=("maya",)), T + 20)
    assert not theo.settling(seen("theo"), T + 20)  # maya has left
    assert not theo.settling(seen("theo", near=("maya",)), T + 200)  # no use waiting any longer
    talk(both, "theo", "Sorry, I can't.", T + 30)
    assert not theo.settling(seen("theo", near=("maya",)), T + 31)


def test_knows_who_is_waiting_for_an_answer() -> None:
    both = pair()
    maya, theo = both
    talk(both, "maya", "I'm hungry. Let's meet at Café in 5 minutes!")
    assert theo.asked_by(seen("theo", near=("maya",)), T + 20) == "maya"
    assert maya.asked_by(seen("maya", near=("theo",)), T + 20) is None
    assert theo.asked_by(seen("theo"), T + 20) is None  # she has left
    talk(both, "theo", "Yes, see you there! I am so hungry.", T + 30)
    assert len(maya.promises) == len(theo.promises) == 1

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
        ("Let's meet at the Café next week.", "Sure!"),  # further off than agents plan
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
    assert len(m.people["maya"].lines) <= 12
    assert all(len(line) < 340 for p in m.people.values() for line in p.lines)


def test_a_repeated_sentence_is_remembered_once() -> None:
    m = Memory("wren")
    m.see(seen("wren", near=["maya"]), T)
    for i in range(3):
        m.said("maya", "wren", "Hey Wren, I have been sitting here all day. ", None, T + i)
    m.said("maya", "wren", "I have been sitting here all day. Shall we walk?", None, T + 9)
    talked = m.about("maya", T + 10)["you_talked"]
    assert [t.strip() for t in talked] == [
        "maya: Hey Wren, I have been sitting here all day.",
        "maya: Shall we walk?",
    ]
    assert len(m.people["maya"].lines) == 4  # the memory itself is untouched


def test_both_see_the_same_thread() -> None:
    both = pair()
    talk(both, "maya", "Hi Theo! How are you?")
    talk(both, "theo", "I'm good, what about you?", T + 100)  # slow answers do not cut it short
    assert both[0].thread("theo") == both[1].thread("maya")
    assert both[0].thread("theo") == [
        ("maya", "Hi Theo! How are you?"),
        ("theo", "I'm good, what about you?"),
    ]
    talk(both, "maya", "Hello again!", T + 5000)  # another day, another conversation
    assert both[1].thread("maya") == [("maya", "Hello again!")]
    assert "maya: Hi Theo! How are you?" in both[1].earlier("maya")


def test_knows_whose_turn_it_is() -> None:
    maya, theo = both = pair()
    a, b = seen("maya", near=("theo",)), seen("theo", near=("maya",))
    talk(both, "maya", "Hi Theo! How are you?")
    assert theo.owes(b, T + 5) == "maya" and maya.owes(a, T + 5) is None
    assert maya.awaiting(a, T + 5) and not theo.awaiting(b, T + 5)
    assert theo.owes(seen("theo"), T + 5) is None  # maya has left
    assert theo.owes(b, T + 900) is None  # the moment has passed
    assert not maya.awaiting(a, T + 90)  # no answer: get on with life
    talk(both, "theo", "Fine, and you?", T + 10)
    assert theo.owes(b, T + 11) is None and maya.owes(a, T + 11) == "theo"


def test_a_conversation_ends_when_both_say_goodbye() -> None:
    maya, theo = both = pair()
    a, b = seen("maya", near=("theo",)), seen("theo", near=("maya",))
    talk(both, "maya", "I have to go now. Bye, Theo!")
    assert theo.owes(b, T + 1) == "maya"
    talk(both, "theo", "Take care, Maya!", T + 5)
    assert maya.owes(a, T + 6) is None and not theo.awaiting(b, T + 6)
    assert theo.parted(T + 60) == {"maya"} and maya.parted(T + 60) == {"theo"}
    assert theo.parted(T + 3600) == set()


def test_a_conversation_cannot_go_on_for_ever() -> None:
    maya, theo = both = pair()
    for i in range(40):
        talk(both, ("maya", "theo")[i % 2], f"And another thing, number {i}.", T + i)
    assert maya.owes(seen("maya", near=("theo",)), T + 40) is None
    assert theo.owes(seen("theo", near=("maya",)), T + 40) is None


@pytest.mark.parametrize(
    ("lines", "place", "minutes"),
    [
        (["Want to walk in the Park?", "Sure, what time?", "In 10 minutes?", "Fine!"], PARK, 10),
        (["Want to meet at the Café?", "Yes! In half an hour?"], CAFE, 30),
        (["Let's meet tomorrow!", "Sure, where?", "At the Café?", "Great!"], CAFE, 1440),
        (["Let's meet at the Café in 5 minutes.", "How about the Park?", "Sure!"], PARK, 5),
        (["Meet me at the Park in 5 minutes?", "I'd say 15 minutes.", "Works for me!"], PARK, 15),
        (["Want to go to the Park?", "Sure! I'm not busy.", "In ten minutes then."], PARK, 10),
        (
            [
                "Want to walk in the Park?",
                "Yes, how about in 20 minutes?",
                "Is in 10 minutes okay for you?",
                "10 minutes is a bit rushed, but I can make it work",
            ],
            PARK,
            10,
        ),
        (
            [
                "Want to walk in the Park?",
                "Yes, how about in 20 minutes?",
                "Is in 10 minutes okay for you?",
                "Not 10, 20, I'd rather not rush",
            ],
            PARK,
            20,
        ),
    ],
)
def test_a_plan_is_worked_out_together(lines: list[str], place: str, minutes: int) -> None:
    both = pair()
    for i, line in enumerate(lines):
        talk(both, ("maya", "theo")[i % 2], line, T + i)
    for m in both:
        assert [p.place for p in m.promises] == [place]
        assert abs(m.promises[0].due - T - minutes * 60) < 10


def test_a_refusal_ends_the_plan() -> None:
    both = pair()
    talk(both, "maya", "Want to walk in the Park in 10 minutes?")
    talk(both, "theo", "Sorry, I can't, I have to work.", T + 5)
    talk(both, "maya", "Great!", T + 9)
    assert not both[0].promises and not both[1].promises


def test_says_what_is_still_open_about_a_plan() -> None:
    maya, theo = both = pair()
    talk(both, "maya", "Want to walk in the Park?")
    assert "maya suggests" in theo.plan_note("maya", T + 1).lower()
    assert "yes or no" in theo.plan_note("maya", T + 1)
    talk(both, "theo", "Sure!", T + 2)
    assert "when" in maya.plan_note("theo", T + 3) and "Park" in maya.plan_note("theo", T + 3)
    talk(both, "maya", "In 10 minutes?", T + 4)
    assert "Park in 10 min" in theo.plan_note("maya", T + 5)


def test_the_bond_changes_with_every_exchange() -> None:
    both = pair()
    m = both[1]
    assert m.about("maya", T)["times_met"] == 0
    talk(both, "maya", "Hi Theo!")
    m.felt("maya", "warmer")
    m.felt("maya", "warmer")
    warm = m.people["maya"].bond
    m.felt("maya", "cooler")
    assert 0 < m.people["maya"].bond < warm
    for _ in range(100):
        m.felt("maya", "warmer")
    assert m.people["maya"].bond <= 100 and "friend" in m.about("maya", T)["you_are"]


def test_promises_count_for_the_bond() -> None:
    m = agreed()
    before = m.people["maya"].bond
    m.see(seen("theo", CAFE, ("maya",)), T + 300)
    assert m.people["maya"].bond > before
    m = agreed()
    m.see(seen("theo", CAFE), T + 300)
    m.see(seen("theo", CAFE), T + 300 + GRACE_S + 1)
    assert m.people["maya"].bond < before


def test_an_older_memory_file_still_opens(tmp_path: Path) -> None:
    old = {"met": 6, "last": T, "lines": ["maya: Hi!"], "kept": 1, "missed": 0, "stood_up": 0}
    path = tmp_path / "theo.json"
    path.write_text(json.dumps({"people": {"maya": old}, "promises": [], "had_built": []}))
    m = Memory.load("theo", path, T + 9)
    assert m.people["maya"].lines == ["maya: Hi!"]
    assert m.people["maya"].bond > 10  # six meetings and a kept promise count for something


def test_does_not_answer_twice_while_its_own_words_are_on_their_way() -> None:
    theo = pair()[1]
    here = seen("theo", near=("maya",))
    theo.said("maya", "theo", "How are you?", "loc:plaza", T)
    theo.speaks("agt_maya", T + 1)  # the world has accepted the answer
    assert theo.owes(here, T + 1.2) is None and theo.awaiting(here, T + 1.2)
    theo.said("theo", "maya", "Fine!", "loc:plaza", T + 1.3)  # and now we hear ourselves
    theo.said("maya", "theo", "Good to hear.", "loc:plaza", T + 1.5)
    assert theo.owes(here, T + 1.6) == "maya"


def test_a_common_word_is_not_somebodys_house() -> None:
    both = Memory("maya"), Memory("theo")
    for m, other in zip(both, ("theo", "maya"), strict=True):
        o = seen(m.me, near=(other,))
        cafe = next(p for p in o.places if p.id == CAFE)
        finns = cafe.model_copy(update={"id": "home:finn", "name": "Finn's House"})
        o.places.append(finns)
        m.see(o, T)
    talk(both, "theo", "How about we meet at the Café?")
    talk(both, "maya", "Perfect, I want to get out of the house! In 20 minutes?", T + 5)
    assert [p.place for p in both[0].promises] == [CAFE] == [p.place for p in both[1].promises]
    talk(both, "theo", "Or shall we meet at Finn's House instead?", T + 9)
    talk(both, "maya", "Sure!", T + 12)
    assert [p.place for p in both[0].promises] == ["home:finn"]


def test_another_time_is_a_counter_proposal_not_a_yes() -> None:
    both = pair()
    talk(both, "maya", "Want to walk in the Park in 10 minutes?")
    talk(
        both,
        "theo",
        "10 minutes is too soon, but I'd love to meet you in 20 minutes instead.",
        T + 5,
    )
    assert not both[0].promises and not both[1].promises
    assert "in 20 min" in both[0].plan_note("theo", T + 6)
    talk(both, "maya", "Sure!", T + 9)
    for m in both:
        assert [(p.place, round((p.due - T) / 60)) for p in m.promises] == [(PARK, 20)]

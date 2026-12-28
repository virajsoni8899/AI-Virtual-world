import json
from pathlib import Path
from typing import Any

import pytest
from conversation import answer_from, reply_messages
from facts import claims, contradicts, remember
from memory import Memory
from test_memory import CAFE, PARK, T, pair, seen, talk

READING = "What are you reading at the moment?"
SIBLINGS = "Do you have any brothers or sisters?"
WORK = "What do you do for work?"


@pytest.mark.parametrize(
    ("text", "question", "topic"),
    [
        ("I'm re-reading Wuthering Heights.", "", "reading"),
        ("A bit of Austen, to be honest.", READING, "reading"),
        ("My sister Nora loves books, she lives by the harbour.", "", "family"),
        ("No, I'm an only child", SIBLINGS, "family"),
        ("I live in a small flat near the library.", "", "home"),
        ("I'm between jobs, just enjoying the city.", WORK, "work"),
        ("Pizza, can't beat a good slice!", "What's your favourite food?", "likes"),
        ("I'm reading Persuasion, have you read it?", "", "reading"),
    ],
)
def test_notes_what_someone_says_about_themselves(text: str, question: str, topic: str) -> None:
    assert [c.topic for c in claims(text, question, T)] == [topic]


@pytest.mark.parametrize(
    "text",
    [
        "Do you have a sister?",
        "That's what friends are for!",
        "Want to go for a walk?",
        "Your brother sounds nice.",
        "The library is lovely today.",
    ],
)
def test_other_talk_is_not_a_fact_about_the_speaker(text: str) -> None:
    assert claims(text, "", T) == []


@pytest.mark.parametrize(
    ("before", "now", "question"),
    [
        ("I'm re-reading Wuthering Heights.", "The Shadow of the Wind by Carlos Zafon", READING),
        ("just a newspaper", "currently reading short stories by Gabriel Marquez", READING),
        ("I'm reading The Night Circus.", "I haven't been reading anything lately.", READING),
        ("I have an older sister, she's a librarian", "No, I don't have any siblings", SIBLINGS),
        ("I have an older sister.", "I have a younger sister who reads a lot", SIBLINGS),
        ("nah, just one sibling, an older sister", "Nah, I'm on my own", SIBLINGS),
        ("My brother Tom works at the harbour.", "No, I don't have any family here.", ""),
        ("My sister Nora is great.", "My sister Ella is a baker.", ""),
        ("My brother Tom is great.", "My cousin Tom is a baker.", ""),
        ("No, I'm an only child", "no, I've got a little sister, a free spirit", SIBLINGS),
        ("I work at a bookstore.", "I'm between jobs, you know?", WORK),
        ("I'm a librarian.", "I work as a nurse.", WORK),
        ("I moved here last year.", "I've lived here all my life.", ""),
        ("I live in a small flat.", "I live in a big old house.", ""),
        ("I love falafel!", "I can't stand falafel.", ""),
        ("Pizza, every time.", "I'm a fan of fresh sushi", "What's your favourite food?"),
    ],
)
def test_finds_a_contradiction(before: str, now: str, question: str) -> None:
    known = claims(before, question, T)
    assert known
    assert contradicts(now, question, known, T + 60) is not None


@pytest.mark.parametrize(
    ("before", "now", "question"),
    [
        ("I'm re-reading Wuthering Heights.", "Still Wuthering Heights, I love it.", READING),
        ("I'm reading Persuasion by Austen.", "I finished Austen, I'm reading Dracula.", READING),
        ("I'm reading Persuasion by Austen.", "I'm feeling fine, thanks", "How are you?"),
        ("I'm reading Persuasion by Austen.", "I'm in the middle of a good chapter", READING),
        ("I have an older sister.", "My sister is a librarian.", ""),
        ("My sister Nora is great.", "My brother Tom is a baker.", ""),
        ("I'm a librarian.", "I work at the library, it's quiet.", WORK),
        ("I live in a small flat.", "I live near the library.", ""),
        ("I love falafel!", "I love a walk in the park.", ""),
        ("I don't have any family here.", "My sister lives in another city.", ""),
        ("Pizza, every time.", "A good slice of pizza!", "What's your favourite food?"),
    ],
)
def test_leaves_what_fits_alone(before: str, now: str, question: str) -> None:
    assert contradicts(now, question, claims(before, question, T), T + 60) is None


def test_one_stray_word_is_not_noted_but_a_no_is() -> None:
    assert claims("haven", "What's your favourite food?", T) == []
    assert [c.topic for c in claims("Nope.", SIBLINGS, T)] == ["family"]


def test_first_words_stay_and_a_finished_book_makes_room() -> None:
    known = remember([], claims("I'm reading Persuasion by Austen.", "", T))
    known = remember(known, claims("I'm in the middle of a book.", "", T + 1))
    assert [f.words for f in known] == ["I'm reading Persuasion by Austen."]
    known = remember(known, claims("I finished Austen, now I'm reading Dracula.", "", T + 2))
    assert [f.words for f in known] == ["I finished Austen, now I'm reading Dracula."]
    known = remember(known, claims("My sister Nora is a baker. My brother Tom is not.", "", T + 3))
    assert len([f for f in known if f.topic == "family"]) == 2


def test_a_book_is_forgotten_after_some_days_a_sister_is_not() -> None:
    known = claims("I'm reading Persuasion by Austen. My sister Nora is a baker.", "", T)
    later = T + 5 * 86_400
    assert contradicts("I'm reading Dracula by Stoker.", "", known, later) is None
    assert contradicts("I don't have any siblings.", "", known, later) is not None


def test_both_sides_note_the_same_words(tmp_path: Path) -> None:
    maya, theo = both = pair()
    talk(both, "maya", READING)
    talk(both, "theo", "A bit of Austen, to be honest", T + 3)
    assert [f.words for f in theo.facts] == ["A bit of Austen, to be honest"]
    assert [f.words for f in maya.people["theo"].told] == ["A bit of Austen, to be honest"]
    assert maya.facts == [] and theo.people["maya"].told == []
    theo.save(tmp_path / "theo.json")
    again = Memory.load("theo", tmp_path / "theo.json", T + 9)
    assert again.facts == theo.facts


def ask(life: Memory, question: str, now: float, who: str = "maya") -> Any:
    life.said(who, life.me, question, "loc:plaza", now)
    return seen(life.me, near=(who,))


def test_the_model_sees_the_facts_before_it_answers_somebody_else() -> None:
    theo = pair()[1]
    ask(theo, READING, T)
    theo.said("theo", "maya", "A bit of Austen, to be honest", "loc:plaza", T + 3)
    theo.said("wren", "theo", "My sister Nora says hello.", "loc:plaza", T + 5)
    o = ask(theo, READING, T + 9, "wren")
    system = reply_messages("You are Theo.", o, theo, "wren", T + 10)[0]["content"]
    assert "A bit of Austen" in system and READING in system
    assert "My sister Nora says hello." in system


def said(raw: str) -> str:
    return json.dumps({"say": raw, "it_felt": "same"})


def test_a_contradiction_is_sent_back_and_in_the_end_never_said() -> None:
    theo = pair()[1]
    ask(theo, SIBLINGS, T)
    theo.said("theo", "maya", "No, I'm an only child.", "loc:plaza", T + 3)
    o = ask(theo, SIBLINGS, T + 2000)
    why = answer_from(said("I have a younger sister!"), o, theo, "maya", T + 2001)
    assert isinstance(why, str) and "only child" in why
    d = answer_from(said("Sure. I have a younger sister!"), o, theo, "maya", T + 2001, final=True)
    assert not isinstance(d, str) and d is not None and d.params["text"] == "Sure."
    d = answer_from(said("I have a younger sister!"), o, theo, "maya", T + 2001, final=True)
    assert not isinstance(d, str) and d is not None
    assert d.params["text"] == "No, I'm an only child."


def clash(life: Memory, o: Any, text: str, now: float, other: str = "maya") -> str | None:
    got = answer_from(said(text), o, life, other, now)
    return got if isinstance(got, str) else None


def test_does_not_take_over_somebody_elses_sister() -> None:
    theo = pair()[1]
    o = ask(theo, "My sister Nora loves books. And you?", T)
    assert clash(theo, o, "My sister Nora loves them too!", T + 1)
    assert not clash(theo, o, "Your sister Nora sounds lovely!", T + 1)


def test_knows_who_it_is_talking_to_and_who_it_is() -> None:
    theo = pair()[1]
    theo.said("wren", "theo", "Hi!", "loc:plaza", T - 5000)
    o = ask(theo, "Hi Theo!", T)
    assert clash(theo, o, "Hey Wren, how are you?", T + 1)
    assert clash(theo, o, "I'm Wren, nice day!", T + 1)
    assert not clash(theo, o, "Hey Maya! I'm Theo.", T + 1)
    assert not clash(theo, seen("theo", near=("maya", "wren")), "Hey Wren, join us!", T + 1)


def test_knows_whether_they_met_before() -> None:
    theo = pair()[1]
    o = ask(theo, "Hi Theo!", T)
    assert clash(theo, o, "Good to see my old friend again!", T + 1)
    assert not clash(theo, o, "Nice to meet you, Maya!", T + 1)
    theo.said("theo", "maya", "Nice to meet you!", "loc:plaza", T + 2)
    o = ask(theo, "Hi again!", T + 5000)
    assert clash(theo, o, "Nice to meet you, Maya!", T + 5001)


def agreed(minutes: int = 20) -> Memory:
    both = pair()
    talk(both, "maya", f"Want to walk in the Park in {minutes} minutes?")
    talk(both, "theo", "Yes!")
    return both[1]


def test_does_not_change_an_agreed_plan_by_mistake() -> None:
    theo = agreed()
    o = ask(theo, "Lovely!", T + 5)
    assert clash(theo, o, "See you at the Café!", T + 6)
    assert clash(theo, o, "See you there in 5 minutes!", T + 6)
    assert not clash(theo, o, "See you at the Park in 20 minutes!", T + 6)
    assert not clash(theo, o, "How about the Café instead?", T + 6)  # asking is fine


def test_does_not_promise_two_people_the_same_time() -> None:
    theo = agreed()
    o = ask(theo, "Want to meet at the Café in 20 minutes?", T + 60, "wren")
    note = reply_messages("You are Theo.", o, theo, "wren", T + 61)[0]["content"]
    assert "Maya" in note and "Park in 19 min" in note
    why = clash(theo, o, "Yes, see you there!", T + 61, "wren")
    assert why and "Maya" in why
    assert not clash(theo, o, "Sorry, I can't, I'm meeting Maya then.", T + 61, "wren")
    d = answer_from(said("Yes, see you there!"), o, theo, "wren", T + 61, final=True)
    assert not isinstance(d, str) and d is not None
    theo.said("theo", "wren", d.params["text"], "loc:plaza", T + 62)
    assert [(p.who, p.place) for p in theo.promises] == [("maya", PARK)]
    o = ask(theo, "Want to meet at the Café in 60 minutes?", T + 70, "wren")
    assert not clash(theo, o, "Yes, see you there!", T + 71, "wren")  # plenty of time between
    theo.said("theo", "wren", "Yes, see you there!", "loc:plaza", T + 72)
    assert {p.place for p in theo.promises} == {PARK, CAFE}


@pytest.mark.parametrize(
    "answer",
    [
        "I'm afraid I promised Maya, I'm meeting Maya at the park in 20 minutes.",
        "I promised Maya I'd meet at the Park in 20 minutes.",
        "I already have plans with Maya.",
    ],
)
def test_telling_someone_about_another_promise_is_a_no(answer: str) -> None:
    theo = agreed()
    o = ask(theo, "Want to meet at the Café in 20 minutes?", T + 60, "wren")
    assert not clash(theo, o, answer, T + 61, "wren")
    theo.said("theo", "wren", answer, "loc:plaza", T + 62)
    theo.said("wren", "theo", "Okay, great!", "loc:plaza", T + 65)
    assert [(p.who, p.place) for p in theo.promises] == [("maya", PARK)]


def test_words_cut_off_in_the_middle_are_not_said() -> None:
    theo = pair()[1]
    o = ask(theo, SIBLINGS, T)
    for cut in ("I don", "haven", "No, I didn"):
        assert answer_from(said(cut), o, theo, "maya", T + 1) is None
    assert answer_from(said("I don't."), o, theo, "maya", T + 1)


def test_a_compliment_is_not_a_fact_about_oneself() -> None:
    assert claims("I love having you around.", "", T) == []
    assert [c.topic for c in claims("I love strong coffee.", "", T)] == ["likes"]

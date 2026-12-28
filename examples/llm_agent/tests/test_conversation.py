import json
from typing import Any

from brain import Decision
from conversation import answer_from, reply_messages, reply_schema
from memory import Memory
from test_memory import T, seen, talk

PERSONA = "Sample persona - replace with your own.\n\nYou are Theo, a laid-back park regular."


def chatting(*lines: str) -> tuple[Memory, Any]:
    both = Memory("maya"), Memory("theo")
    for m, other in zip(both, ("theo", "maya"), strict=True):
        m.see(seen(m.me, near=(other,)), T)
    for i, line in enumerate(lines):
        talk(both, ("maya", "theo")[i % 2], line, T + i)
    return both[1], seen("theo", near=("maya",))


def test_the_last_thing_the_model_reads_is_what_was_just_said() -> None:
    life, o = chatting("Hi Theo!", "Hi Maya, how are you?", "Good! What are you reading?")
    msgs = reply_messages(PERSONA, o, life, "maya", T + 5)
    assert [m["role"] for m in msgs] == ["system", "user", "assistant", "user"]
    assert msgs[-1]["content"] == "Good! What are you reading?"
    assert json.loads(msgs[2]["content"])["say"] == "Hi Maya, how are you?"
    system = msgs[0]["content"]
    assert "laid-back park regular" in system and "Sample persona" not in system
    assert "Maya" in system and "walk_s" not in system and "coins" not in system


def test_two_lines_in_a_row_are_one_turn() -> None:
    life, o = chatting("Hi Theo!")
    life.said("maya", "theo", "Are you there?", "loc:plaza", T + 3)
    msgs = reply_messages(PERSONA, o, life, "maya", T + 5)
    assert msgs[-1] == {"role": "user", "content": "Hi Theo! Are you there?"}


def test_when_it_spoke_first_the_thread_still_starts_with_the_other() -> None:
    life, o = chatting()
    life.said("theo", "maya", "Hi Maya!", "loc:plaza", T)
    life.said("maya", "theo", "Hi! How are you?", "loc:plaza", T + 1)
    msgs = reply_messages(PERSONA, o, life, "maya", T + 5)
    assert [m["role"] for m in msgs] == ["system", "user", "assistant", "user"]


def test_an_open_plan_is_part_of_the_question() -> None:
    life, o = chatting("Want to go for a walk in the Park?")
    assert "yes or no" in reply_messages(PERSONA, o, life, "maya", T + 5)[0]["content"]


def test_a_long_talk_is_rounded_off() -> None:
    life, o = chatting(*(f"Line number {i} of our talk." for i in range(11)))
    assert "goodbye" in reply_messages(PERSONA, o, life, "maya", T + 20)[0]["content"]
    life, o = chatting("Hi Theo!")
    assert "goodbye" not in reply_messages(PERSONA, o, life, "maya", T + 20)[0]["content"]
    leaving = reply_messages(PERSONA, o, life, "maya", T + 20, must_go=True)[0]["content"]
    assert "goodbye" in leaving


def test_the_reply_goes_to_the_one_who_spoke_and_moves_the_bond() -> None:
    life, o = chatting("Hi Theo! How are you?")
    assert "it_felt" in reply_schema()["required"]
    d = answer_from(
        json.dumps({"say": "I'm good, and you?", "it_felt": "warmer"}), o, life, "maya", T + 9
    )
    assert isinstance(d, Decision)
    assert (d.action, d.params) == ("say", {"text": "I'm good, and you?", "to": "agt_maya"})
    assert life.people["maya"].bond > 0


def test_a_useless_or_repeated_answer_is_not_said() -> None:
    line = "I am reading an old book about ships."
    life, o = chatting("What are you reading?", line, "Tell me more! Do you like it?")
    for raw in ("not json", json.dumps({"say": ""}), json.dumps({"say": "say"})):
        assert answer_from(raw, o, life, "maya", T + 9) is None
    assert answer_from(json.dumps({"say": line}), o, life, "maya", T + 9) is None
    d = answer_from(json.dumps({"say": f"{line} Yes, a lot!"}), o, life, "maya", T + 9)
    assert isinstance(d, Decision) and d.params["text"] == "Yes, a lot!"


def test_a_word_from_the_form_is_not_said_aloud() -> None:
    life, o = chatting("I'm so excited!")
    raw = json.dumps({"say": "Warmer! Glad you're excited.", "it_felt": "warmer"})
    d = answer_from(raw, o, life, "maya", T + 9)
    assert isinstance(d, Decision) and d.params["text"] == "Glad you're excited."
    raw = json.dumps({"say": "Warmer, glad I could help!", "it_felt": "warmer"})
    d = answer_from(raw, o, life, "maya", T + 9)
    assert isinstance(d, Decision) and d.params["text"] == "glad I could help!"
    raw = json.dumps({"say": "Same, I'm a bit worn out.", "it_felt": "same"})  # real speech
    d = answer_from(raw, o, life, "maya", T + 9)
    assert isinstance(d, Decision) and d.params["text"] == "Same, I'm a bit worn out."
    raw = json.dumps({"say": "Same here, I can't wait!", "it_felt": "same"})
    d = answer_from(raw, o, life, "maya", T + 9)
    assert isinstance(d, Decision) and d.params["text"] == "Same here, I can't wait!"

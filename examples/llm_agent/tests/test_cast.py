from typing import Any

import pytest
from providers import short_thought
from run_residents import CAST, NAMES, Role, cast


def test_everyone_shares_one_model_but_not_one_temper() -> None:
    assert set(CAST) == set(NAMES)
    assert {r.model for r in cast(installed=set()).values()} == {"llama3.2:3b"}
    assert {r.model for r in CAST.values()} == {"llama3.2:3b"}
    assert len({r.temperature for r in CAST.values()}) > 1


def test_a_model_that_is_not_installed_is_replaced_not_missed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setitem(CAST, "wren", Role("other:3b", 0.9))
    monkeypatch.setitem(CAST, "theo", Role("missing:3b", 0.9))
    chosen = cast(installed={"llama3.2:3b", "other:3b"})
    assert chosen["wren"].model == "other:3b"
    others = {n: r for n, r in chosen.items() if n != "wren"}
    assert {r.model for r in others.values()} == {"llama3.2:3b"}
    assert others["sam"].temperature == CAST["sam"].temperature


def test_agent_model_puts_everyone_on_one_model(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AGENT_MODEL", "my-model")
    assert {r.model for r in cast(installed=set()).values()} == {"my-model"}


def test_thinks_briefly_when_alone_and_just_talks_in_company() -> None:
    thought = {"type": "string"}
    alone: dict[str, Any] = {"properties": {"thought": thought, "do": {}}, "required": ["thought"]}
    assert short_thought(alone)["properties"]["thought"]["maxLength"] <= 100
    company = {"properties": {"thought": thought, "say": {}}, "required": ["thought", "say"]}
    brisk = short_thought(company)
    assert list(brisk["properties"]) == ["say"] and brisk["required"] == ["say"]
    assert company["required"] == ["thought", "say"] and thought == {"type": "string"}

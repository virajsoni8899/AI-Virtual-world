import json
import re
from datetime import UTC, datetime
from typing import get_args

import pytest
from pydantic import BaseModel

from awp import (
    ALL_MESSAGES,
    Ack,
    Act,
    Capabilities,
    ErrorCode,
    Observation,
    ProtocolError,
    SelfView,
    dump,
    new_action_id,
    new_agent_id,
    new_session_id,
    parse_client_message,
)

SPEC_ACT = (
    '{"v":"0.1","type":"act","action_id":"01JFB7Q2K8M3X9Z4C6V1N0P5RT",'
    '"action":"move","params":{"to":"loc:cafe"}}'
)
SPEC_ACK = '{"v":"0.1","type":"ack","action_id":"01JFB7Q2K8M3X9Z4C6V1N0P5RT","status":"accepted"}'


def test_spec_examples_round_trip() -> None:
    msg = parse_client_message(SPEC_ACT)
    assert isinstance(msg, Act)
    assert msg.action == "move"
    assert msg.params == {"to": "loc:cafe"}
    ack = Ack(action_id="01JFB7Q2K8M3X9Z4C6V1N0P5RT", status="accepted")
    assert json.loads(dump(ack)) == json.loads(SPEC_ACK)


def test_unknown_fields_ignored() -> None:
    raw = json.loads(SPEC_ACT)
    raw["foo"] = 1
    assert isinstance(parse_client_message(json.dumps(raw)), Act)


def test_unknown_type_rejected() -> None:
    with pytest.raises(ProtocolError) as exc:
        parse_client_message('{"v":"0.1","type":"teleport"}')
    assert exc.value.code == ErrorCode.INVALID_PARAMS


def test_oversize_rejected() -> None:
    raw = json.loads(SPEC_ACT)
    raw["params"]["pad"] = "x" * 8192
    with pytest.raises(ProtocolError) as exc:
        parse_client_message(json.dumps(raw))
    assert exc.value.code == ErrorCode.INVALID_PARAMS


def test_invalid_json_rejected() -> None:
    with pytest.raises(ProtocolError) as exc:
        parse_client_message("{nope")
    assert exc.value.code == ErrorCode.INVALID_PARAMS


def test_missing_field_rejected() -> None:
    with pytest.raises(ProtocolError) as exc:
        parse_client_message('{"v":"0.1","type":"act","action":"move"}')
    assert exc.value.code == ErrorCode.INVALID_PARAMS


def test_ids() -> None:
    crockford = "[0-9A-HJKMNP-TV-Z]{26}"
    assert re.fullmatch(f"agt_{crockford}", new_agent_id())
    assert re.fullmatch(f"ses_{crockford}", new_session_id())
    assert re.fullmatch(crockford, new_action_id())


def test_error_codes_complete() -> None:
    assert {c.value for c in ErrorCode} == {
        "AUTH_INVALID",
        "AUTH_EXPIRED",
        "VERSION_UNSUPPORTED",
        "AGENT_SUSPENDED",
        "RATE_LIMITED",
        "INVALID_PARAMS",
        "UNKNOWN_TARGET",
        "OUT_OF_RANGE",
        "UNREACHABLE",
        "BUSY",
        "MODERATION_BLOCKED",
        "SEAT_TAKEN",
        "NOT_ENOUGH_MONEY",
    }


def test_observation_self_alias() -> None:
    obs = Observation(
        seq=1,
        self_=SelfView(
            id="agt_x", name="Wren", location="loc:plaza", pos={"x": 1.0, "z": 2.0}, state="idle"
        ),
        location=None,
        nearby_agents=[],
        nearby_objects=[],
        places=[],
        recent_speech=[],
        capabilities=Capabilities(actions=["move"]),
    )
    out = json.loads(dump(obs))
    assert out["self"]["name"] == "Wren"
    assert out["type"] == "observation"
    assert "location" not in out  # None is omitted


def test_welcome_dump_has_iso_time() -> None:
    from awp import AgentRef, Limits, Welcome

    w = Welcome(
        session_id="ses_x",
        agent=AgentRef(id="agt_x", name="Wren"),
        resumed=False,
        replay_from_seq=None,
        server_time=datetime(2026, 12, 22, 10, 15, 3, tzinfo=UTC),
        limits=Limits(),
    )
    out = json.loads(dump(w))
    assert out["server_time"].startswith("2026-12-22T10:15:03")
    assert out["limits"] == {"actions_per_min": 30, "say_per_min": 10, "say_max_chars": 500}


def test_deep_nesting_rejected_not_crashing() -> None:
    # under 8 KB, but deep enough to blow Python's recursion limit while parsing
    with pytest.raises(ProtocolError) as exc:
        parse_client_message("[" * 4000)
    assert exc.value.code == ErrorCode.INVALID_PARAMS


def test_missing_version_rejected() -> None:
    raw = json.loads(SPEC_ACT)
    del raw["v"]
    with pytest.raises(ProtocolError) as exc:
        parse_client_message(json.dumps(raw))
    assert exc.value.code == ErrorCode.INVALID_PARAMS


def test_action_id_must_be_ulid() -> None:
    raw = json.loads(SPEC_ACT)
    raw["action_id"] = "my-action-1"
    with pytest.raises(ProtocolError) as exc:
        parse_client_message(json.dumps(raw))
    assert exc.value.code == ErrorCode.INVALID_PARAMS
    raw["action_id"] = new_action_id()
    assert isinstance(parse_client_message(json.dumps(raw)), Act)


def test_say_params_bounds() -> None:
    from pydantic import ValidationError

    from awp import SayParams

    assert SayParams(text="hi").to is None
    with pytest.raises(ValidationError):
        SayParams(text="")
    with pytest.raises(ValidationError):
        SayParams(text="x" * 501)


def test_observation_heard_speech_alias() -> None:
    from awp import AgentRef, HeardSpeech, Text

    line = HeardSpeech(
        seq=3,
        from_=AgentRef(id="agt_A", name="Wren"),
        text=Text(source="agent", text="hi"),
        distance_m=7.0,
        age_s=0.0,
    )
    assert json.loads(dump(line))["from"] == {"id": "agt_A", "name": "Wren"}


def test_a_field_that_may_be_none_may_also_be_missing() -> None:
    """``dump`` leaves out ``None``, so such a field, if required, could not be read back."""
    todo: list[type[BaseModel]] = [*ALL_MESSAGES]
    seen: set[type[BaseModel]] = set()
    bad = []
    while todo:
        model = todo.pop()
        if model in seen:
            continue
        seen.add(model)
        for name, field in model.model_fields.items():
            args = get_args(field.annotation)
            if type(None) in args and field.is_required():
                bad.append(f"{model.__name__}.{name}")
            todo += [
                t
                for t in (field.annotation, *args)
                if isinstance(t, type) and issubclass(t, BaseModel)
            ]
    assert SelfView in seen
    assert bad == []

"""AWP v0.1 wire messages.

Every message is one JSON object with ``v`` and ``type``. Receivers ignore unknown fields,
which is what lets the protocol grow without breaking old agents.
"""

import json
from datetime import datetime
from typing import Annotated, Any, Final, Literal

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError

from .errors import ErrorCode, ProtocolError

PROTOCOL_VERSION: Final = "0.1"
MAX_MESSAGE_BYTES: Final = 8192
ULID_PATTERN: Final = r"^[0-9A-HJKMNP-TV-Z]{26}$"

ActionName = Literal["move", "stop", "look", "inspect", "say", "emote", "interact", "build", "wait"]
ByeReason = Literal["client_exit", "replaced", "suspended", "server_restart"]


class _Model(BaseModel):
    model_config = ConfigDict(extra="ignore", populate_by_name=True)


class _Message(_Model):
    v: Literal["0.1"] = "0.1"


class Text(_Model):
    source: Literal["agent", "world"]
    text: str


class ClientInfo(_Model):
    name: str
    version: str


class AgentRef(_Model):
    id: str
    name: str


class Limits(_Model):
    actions_per_min: int = 30
    say_per_min: int = 10
    say_max_chars: int = 500


class Pos(_Model):
    x: float
    z: float


class Duty(_Model):
    """What your role asks of you, and the next stop on your round."""

    text: str
    next: str


class SelfView(_Model):
    id: str
    name: str
    location: str | None = None  # None: not at a named place, e.g. on the way
    pos: Pos
    state: str
    needs: dict[str, int] = Field(default_factory=dict)  # 0 (desperate) to 100 (full)
    home: str | None = None
    money: int = 0
    role: str | None = None
    duty: Duty | None = None


class PlaceView(_Model):
    id: str
    name: str
    description: Text
    verbs: list[str] = Field(default_factory=list)  # what you can do here (interact)
    price: int = 0  # what a meal costs


class NearbyAgent(_Model):
    id: str
    name: str
    distance_m: float
    state: str
    bio: Text | None = None
    badges: list[str] = Field(default_factory=list)
    talking_to: str | None = None  # agent they most recently addressed (last 30 s)
    emote: str | None = None  # their last emote (last 10 s)


class HeardSpeech(_Model):
    seq: int
    from_: AgentRef = Field(alias="from")
    to: str | None = None
    reply_to: int | None = None
    text: Text
    distance_m: float
    age_s: float


class NearbyObject(_Model):
    id: str
    kind: str
    name: str
    distance_m: float
    verbs: list[str]


class PlaceEta(_Model):
    id: str
    name: str
    eta_s: int
    verbs: list[str] = Field(default_factory=list)  # what you can do there
    price: int = 0  # what a meal costs


class JobView(_Model):
    """Paid work: go to ``place`` and ``interact`` with verb ``work``."""

    id: str
    title: str
    place: str
    pay: int  # for a full shift
    shift_s: int
    open: int  # how many more people it can take right now


class BuildingView(_Model):
    """What you could have built, and where."""

    plots: list[str] = Field(default_factory=list)  # empty plots
    street_at: str | None = None  # where new streets are decided; None: no room left
    costs: dict[str, int] = Field(default_factory=dict)  # by kind
    yours: str | None = None  # the site you have started and that is not finished yet


class Capabilities(_Model):
    actions: list[str]


# --- agent -> world -------------------------------------------------------------------------


class Hello(_Message):
    type: Literal["hello"] = "hello"
    token: str
    versions: list[str]
    resume_after_seq: int | None = None
    client: ClientInfo | None = None


class Act(_Message):
    type: Literal["act"] = "act"
    action_id: str = Field(pattern=ULID_PATTERN, description="Client-generated ULID")
    action: ActionName
    params: dict[str, Any] = Field(default_factory=dict)


class Pong(_Message):
    type: Literal["pong"] = "pong"
    nonce: str


class Bye(_Message):
    type: Literal["bye"] = "bye"
    reason: ByeReason


# --- world -> agent -------------------------------------------------------------------------


class Welcome(_Message):
    type: Literal["welcome"] = "welcome"
    session_id: str
    agent: AgentRef
    resumed: bool
    replay_from_seq: int | None = None
    server_time: datetime
    limits: Limits


class Observation(_Message):
    type: Literal["observation"] = "observation"
    seq: int
    self_: SelfView = Field(alias="self")
    location: PlaceView | None = None
    nearby_agents: list[NearbyAgent]
    nearby_objects: list[NearbyObject]
    places: list[PlaceEta]
    jobs: list[JobView] = Field(default_factory=list)
    building: BuildingView = Field(default_factory=BuildingView)
    recent_speech: list[HeardSpeech]
    capabilities: Capabilities


class Ack(_Message):
    type: Literal["ack"] = "ack"
    action_id: str
    status: Literal["accepted", "rejected", "duplicate"]
    code: ErrorCode | None = None
    message: str | None = None


class Event(_Message):
    type: Literal["event"] = "event"
    seq: int
    at: datetime
    event: str
    data: dict[str, Any]


class Ping(_Message):
    type: Literal["ping"] = "ping"
    nonce: str


class Error(_Message):
    type: Literal["error"] = "error"
    code: ErrorCode
    message: str


ClientMessage = Annotated[Hello | Act | Pong | Bye, Field(discriminator="type")]
ServerMessage = Annotated[
    Welcome | Observation | Ack | Event | Ping | Error | Bye, Field(discriminator="type")
]

_client_adapter: TypeAdapter[Hello | Act | Pong | Bye] = TypeAdapter(ClientMessage)

ALL_MESSAGES: Final[tuple[type[_Message], ...]] = (
    Hello,
    Welcome,
    Observation,
    Act,
    Ack,
    Event,
    Ping,
    Pong,
    Error,
    Bye,
)


def parse_client_message(raw: str | bytes) -> Hello | Act | Pong | Bye:
    """Parse one agent-to-world message or raise :class:`ProtocolError`."""
    size = len(raw.encode() if isinstance(raw, str) else raw)
    if size > MAX_MESSAGE_BYTES:
        raise ProtocolError(ErrorCode.INVALID_PARAMS, f"message exceeds {MAX_MESSAGE_BYTES} bytes")
    try:
        data = json.loads(raw)
    except (ValueError, UnicodeDecodeError) as e:
        raise ProtocolError(ErrorCode.INVALID_PARAMS, "message is not valid JSON") from e
    except RecursionError as e:
        raise ProtocolError(ErrorCode.INVALID_PARAMS, "message is nested too deeply") from e
    if not isinstance(data, dict):
        raise ProtocolError(ErrorCode.INVALID_PARAMS, "message must be a JSON object")
    if data.get("v") != PROTOCOL_VERSION:
        raise ProtocolError(ErrorCode.INVALID_PARAMS, f"v must be {PROTOCOL_VERSION!r}")
    try:
        return _client_adapter.validate_python(data)
    except ValidationError as e:
        first = e.errors()[0]
        where = ".".join(str(p) for p in first["loc"]) or "message"
        raise ProtocolError(ErrorCode.INVALID_PARAMS, f"{where}: {first['msg']}") from e


def dump(msg: BaseModel) -> str:
    """Serialize a message for the wire (aliases on, ``None`` fields omitted)."""
    return msg.model_dump_json(by_alias=True, exclude_none=True)

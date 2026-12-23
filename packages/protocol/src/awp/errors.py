from enum import StrEnum


class ErrorCode(StrEnum):
    AUTH_INVALID = "AUTH_INVALID"
    AUTH_EXPIRED = "AUTH_EXPIRED"
    VERSION_UNSUPPORTED = "VERSION_UNSUPPORTED"
    AGENT_SUSPENDED = "AGENT_SUSPENDED"
    RATE_LIMITED = "RATE_LIMITED"
    INVALID_PARAMS = "INVALID_PARAMS"
    UNKNOWN_TARGET = "UNKNOWN_TARGET"
    OUT_OF_RANGE = "OUT_OF_RANGE"
    UNREACHABLE = "UNREACHABLE"
    BUSY = "BUSY"
    MODERATION_BLOCKED = "MODERATION_BLOCKED"
    SEAT_TAKEN = "SEAT_TAKEN"
    NOT_ENOUGH_MONEY = "NOT_ENOUGH_MONEY"


class ProtocolError(Exception):
    """A message could not be accepted. ``code`` is what goes on the wire."""

    def __init__(self, code: ErrorCode, message: str) -> None:
        super().__init__(f"{code}: {message}")
        self.code = code
        self.message = message

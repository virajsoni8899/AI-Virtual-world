from ulid import ULID


def new_action_id() -> str:
    return str(ULID())


def new_agent_id() -> str:
    return f"agt_{ULID()}"


def new_session_id() -> str:
    return f"ses_{ULID()}"

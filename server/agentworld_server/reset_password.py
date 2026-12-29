"""For whoever runs the world: make a link with which someone can choose a new password.

uv run python -m agentworld_server.reset_password ann --url https://<id>.ngrok-free.app
"""

import argparse
import asyncio
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path

from agentworld_server import passwords
from agentworld_server.persistence.pg import PgStore
from agentworld_server.persistence.sqlite import SqliteStore
from agentworld_server.persistence.store import Store
from agentworld_server.settings import REPO_ROOT, Settings

LINK_LASTS = timedelta(hours=1)


def _open_store(data: Path | None) -> Store:
    settings = Settings()
    if data is None and settings.database_url:
        return PgStore(settings.database_url)
    path = data or settings.data_path or REPO_ROOT / "var" / "world.db"
    if not path.exists():
        sys.exit(f"No world is kept in {path}. Say where it is with --data.")
    return SqliteStore(path)


async def make_link(store: Store, login: str, url: str) -> str:
    try:
        account = await store.find_account(login)
        if account is None:
            sys.exit(f"No account has the username or email {login!r}.")
        token = passwords.new_token()
        until = datetime.now(UTC) + LINK_LASTS
        await store.add_reset(passwords.token_hash(token), account.id, until)
    finally:
        await store.close()
    return (
        f"Send this link to {account.email} and to nobody else.\n"
        f"It works once, for one hour, and lets {account.username} choose a new password:\n\n"
        f"{url.rstrip('/')}/#reset={token}\n"
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Make a link to choose a new password.")
    parser.add_argument("login", help="username or email of the account")
    parser.add_argument(
        "--url", default="http://localhost:8000", help="where people open the world"
    )
    parser.add_argument("--data", type=Path, help="the world's file, if not var/world.db")
    args = parser.parse_args()
    print(asyncio.run(make_link(_open_store(args.data), args.login, args.url)))


if __name__ == "__main__":
    main()

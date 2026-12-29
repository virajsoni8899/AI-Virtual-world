"""accounts with a password, their logins and reset links

Revision ID: 0003
Revises: 0002
"""

from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        "CREATE TABLE accounts (id TEXT PRIMARY KEY REFERENCES owners(id), username TEXT NOT NULL,"
        " email TEXT NOT NULL, password TEXT NOT NULL,"
        " created_at TIMESTAMPTZ NOT NULL DEFAULT now())"
    )
    op.execute("CREATE UNIQUE INDEX accounts_username ON accounts (lower(username))")
    op.execute("CREATE UNIQUE INDEX accounts_email ON accounts (lower(email))")
    for table in ("logins", "resets"):
        op.execute(
            f"CREATE TABLE {table} (token_hash TEXT PRIMARY KEY,"
            " account_id TEXT NOT NULL REFERENCES accounts(id), expires_at TIMESTAMPTZ NOT NULL)"
        )


def downgrade() -> None:
    for table in ("resets", "logins", "accounts"):
        op.execute(f"DROP TABLE IF EXISTS {table}")

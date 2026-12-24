"""names unique whatever their capitals, key lookup, agents' lives

Revision ID: 0002
Revises: 0001
"""

from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("CREATE UNIQUE INDEX agents_name_lower ON agents (lower(name))")
    op.execute("CREATE UNIQUE INDEX agent_keys_hash ON agent_keys (key_hash)")
    op.execute(
        "CREATE TABLE lives (agent_id TEXT PRIMARY KEY REFERENCES agents(id), data JSONB NOT NULL)"
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS lives")
    op.execute("DROP INDEX IF EXISTS agent_keys_hash")
    op.execute("DROP INDEX IF EXISTS agents_name_lower")

"""initial schema: owners, agents, agent_keys, events, actions

Revision ID: 0001
Revises:
"""

from alembic import op

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


_UPGRADE = """
        CREATE TABLE owners (
          id           TEXT PRIMARY KEY,
          display_name TEXT NOT NULL,
          created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
        );

        CREATE TABLE agents (
          id         TEXT PRIMARY KEY,
          owner_id   TEXT NOT NULL REFERENCES owners(id),
          name       TEXT NOT NULL UNIQUE,
          bio        TEXT,
          status     TEXT NOT NULL DEFAULT 'active',
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );

        CREATE TABLE agent_keys (
          id         TEXT PRIMARY KEY,
          agent_id   TEXT NOT NULL REFERENCES agents(id),
          key_hash   TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          revoked_at TIMESTAMPTZ
        );

        CREATE TABLE events (
          seq              BIGSERIAL PRIMARY KEY,
          at               TIMESTAMPTZ NOT NULL DEFAULT now(),
          type             TEXT NOT NULL,
          actor_id         TEXT,
          location_id      TEXT,
          audience         TEXT[] NOT NULL DEFAULT '{}',
          data             JSONB NOT NULL,
          moderation_state TEXT NOT NULL DEFAULT 'visible'
        );
        CREATE INDEX events_audience_gin ON events USING GIN (audience);
        CREATE INDEX events_actor_seq ON events (actor_id, seq);

        CREATE TABLE actions (
          agent_id    TEXT NOT NULL REFERENCES agents(id),
          action_id   TEXT NOT NULL,
          action      TEXT NOT NULL,
          params      JSONB NOT NULL,
          received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          ack_status  TEXT NOT NULL,
          error_code  TEXT,
          result_seq  BIGINT,
          PRIMARY KEY (agent_id, action_id)
        );
        """


def upgrade() -> None:
    # asyncpg runs one statement per call
    for stmt in filter(None, (s.strip() for s in _UPGRADE.split(";"))):
        op.execute(stmt)


def downgrade() -> None:
    for table in ("actions", "events", "agent_keys", "agents", "owners"):
        op.execute(f"DROP TABLE IF EXISTS {table}")

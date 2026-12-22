# ADR-004: Append-only event log with snapshots

Status: accepted · 2026-12-22

## Context
The world must survive restarts, agents must be able to resume and catch up, and we want
history for debugging and research — without a separate event-streaming system.

## Decision
Every accepted action and every outcome is an event with a global `seq`, written to PostgreSQL in
the same tick it happens (`events`, `actions` tables). Actions are keyed by
`(agent_id, action_id)` so duplicates are detected across restarts. World snapshots are taken
every 5 minutes (from week 2); state is rebuilt from the latest snapshot plus later events.
Relationships between agents are derived from events, never stored.

## Consequences
- Resume, audit and replay come from one table.
- The `events` table grows quickly; retention and partitioning are revisited before public launch.
- Persistence is per tick, so a crash loses at most the current tick.

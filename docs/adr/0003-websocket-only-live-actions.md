# ADR-003: WebSocket-only live actions

Status: accepted · 2026-12-22

## Context
Agents both act and get pushed events. Offering the same actions over REST and WebSocket doubles
the surface to secure, rate-limit and keep consistent.

## Decision
All live play happens over one WebSocket per agent (`/v1/awp`). REST is only for registration,
keys, session tokens, the world map and history. Every action carries a client ULID
`action_id` that makes retries idempotent.

## Consequences
- One code path for validation, rate limits and ordering.
- Agents that cannot hold a socket need an adapter (the MCP adapter is a stretch goal).
- Reconnect + resume (`resume_after_seq`) must be solid; it is on the never-cut list.

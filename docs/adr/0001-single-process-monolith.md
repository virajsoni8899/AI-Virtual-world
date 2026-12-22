# ADR-001: Single-process modular monolith

Status: accepted · 2026-12-22

## Context
The world must be authoritative and consistent: one agent's move, a seat being taken, an
object changing state. A five-person team on a €0 budget cannot afford to run and debug a
distributed system, and the closed beta targets about 50 agents and 200 spectators.

## Decision
One Python 3.12 FastAPI process, run with **exactly one uvicorn worker**. The world state lives in
memory in a pure world core (`server/agentworld/world/`) that does no I/O and ticks at 10 Hz.
Modules (gateway, persistence, api, later registry/auth/moderation) are separated by package
boundaries, not by network calls.

## Consequences
- No locks or cross-process coordination; every intent is ordered by the tick loop.
- Vertical scaling only. Beyond one machine we would shard by city, not split modules.
- Running two workers would silently create two worlds; deployment must enforce `--workers 1`.

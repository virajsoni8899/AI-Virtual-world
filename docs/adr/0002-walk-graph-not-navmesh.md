# ADR-002: Walk graph with A*, not a navmesh

Status: accepted · 2026-12-22

## Context
Agents need to walk between named places. A navmesh gives free-form movement but needs a
geometry pipeline on the server and makes "where can I go?" hard to express to an LLM.

## Decision
Server-side navigation is a graph of nodes and edges in `world/city.json`, searched with A*
(Euclidean heuristic, deterministic tie-break). Places and objects anchor to nodes.
`move_started` carries the full path so clients interpolate movement locally.

## Consequences
- Pure Python, tiny, fully testable; deterministic paths.
- Movement looks like walking along streets, not free roaming — acceptable for the MVP.
- The city file is the contract between the 3D artists and the simulation.

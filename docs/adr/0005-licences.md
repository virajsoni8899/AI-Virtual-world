# ADR-005: Licences

Status: accepted (default of open decision D1) · 2026-12-22

## Context
The project is open source and wants both broad adoption of the code and independent
implementations of the protocol.

## Decision
- Code: Apache License 2.0 (patent grant, business-friendly).
- Protocol specification and JSON Schemas (`protocol/`): CC BY 4.0, so anyone may implement or
  republish the spec with attribution.
- Third-party 3D assets: CC0 only, each pack's licence recorded in `apps/web/ASSETS.md`.

## Consequences
- Contributions are accepted under the same licences; a DCO or CLA decision is deferred to beta.
- Asset packs whose licence forbids redistribution in a public repository are excluded.

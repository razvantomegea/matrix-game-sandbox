# ADR 0001 — Architecture of the Matrix sandbox

Status: Accepted · 2026-12-16 (rev 2)

## Context
We're building a browser first-person action game in three phases. It must use no external assets, hold a median of at least 55 FPS at 1080p (targeting 60 FPS), and keep the gameplay logic testable by one engineer.

## Decision
- Vite + strict TypeScript, one ES module per concern. `src/player.ts` is the behavioral home for movement.
- `WebGLRenderer` (WebGL2) only. WebGPU/TSL is deferred until the shaders have settled.
- A fixed 120 Hz simulation step with two time scales (world, player) supplied by `timescale.ts`, and render-time camera interpolation via `loop.alpha`.
- Gameplay logic is pure functions over plain state plus a hand-written AABB grid (`collision.ts`) with swept vertical roof checks. Three.js scene objects exist only in the render/FX modules.
- Cross-module reactions travel through one `GameEvent` callback (`launch` / `boom` / `impact` / `land`) with normalized `strength`, which is the seam for Phase 3 Agents.

## Alternatives rejected
- Single-file `index.html`: becomes unmaintainable by Phase 3.
- Rapier physics now: a large WASM dependency that's only needed for ragdolls later.
- An ECS framework: speculative structure for fewer than 10 entity types.

## Consequences
- Logic can be tested with Vitest without WebGL.
- Adding WebGPU later means porting the custom shaders (Code Vision, rain).
- Ragdolls and realistic tumbling need a later ADR that brings in Rapier.

# ADR 0006 — Stunts and an original hero

Status: Accepted · 2026-12-22

## Context

The player could jump, wall-run, fly and strike, but had no acrobatics. The hero and choreography added here are original, not Neo or recreated film scenes. The existing character stays selectable.

## Decision

- **Procedural poses only (D-04).** Imported clips get their own plan, because no clip has been inspected. Candidate sources are the Quaternius libraries, listed as CC0. No raw Mixamo files, film footage or ripped models.
- **Stunt state lives in `PlayerState` (D-08),** so `src/player.ts` alone chooses and moves stunts. Rejected: a separate system that writes `player.pos`.
- **`blocked` is a field on `StuntState` (D-09),** set by the simulation each step. Rejected: masking `intent.stunt`, which misses rolls started by landing.
- **Flips rotate the model root directly (D-10).** Rejected: an extra group, which breaks consumers of the actor's child hierarchy.
- **Ground contact uses `Box3.setFromObject(model, true)` (D-11).** Rejected: hand-placed sample points, which left up to 6.7 cm of mesh underground. Cost: every hero vertex is read each frame while a ground stunt runs or fades.
- **Two hero views, one visible (D-13).** `neo.glb` loading is untouched, so a dropped-in model shows only after pressing `K`.
- **Combat owns strike suspension (D-14)** through the `strikesSuspended` context field. Rejected: a second buffer in the simulation that patches combat's private state.
- **Interrupted stunts carry the previous pose, weight and rotation (D-15)** and ease them out. Rejected: easing only when no stunt is active, which snapped by about 70° when a twist became a landing roll.
- **Phase 2 D-03 is amended (D-16):** strikes and guard stay available in every movement mode, but are suspended while a stunt plays.

## Consequences

- Holding sprint, slide chains into slide, so repeated slides stay under bullets much of the time.
- A late press in a twist becomes a landing roll, so rolls can start from a low jump.
- The sweep damages every Agent in range and may need balancing.
- Low profile does not apply to Agent melee.

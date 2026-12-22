# ADR 0004 — Neo martial arts, coat cloth and mocap clips

Status: Accepted · 2026-12-17

## Context

Neo's procedural body read as a mannequin: arm-only strikes, sliding feet and three rigid coat panels. A dropped-in `neo.glb` played only its first animation.

## Decision

- **D-02 Visual stages only:** anticipation, snap, hold and recovery are derived from the existing `COMBAT` timings. Gameplay recovery is unchanged; the visual settle runs longer and the next strike overrides it.
- **D-03 Global hit-stop on landed hits,** reusing `hitStopTimer`, fired at the snap peak. Hits register when the limb is not yet extended.
- **D-05 Lunge as position displacement** in `src/strike-lunge.ts`, because ground velocity is overwritten from input every step.
- **D-06 Clips beside the model:** `public/models/neo.glb` plus `public/models/neo/anims/`. The virtual module lists top-level files and the clip files, never directories, so `neo/` is not mistaken for a model.
- **D-07 Fallback chain** for missing clips; no full procedural-to-Mixamo retarget.
- **D-10 Agents share the pose solver,** so they get the new silhouettes without a second code path.
- **D-11 Strike clips are scrubbed, not played,** so mocap stays locked to combat phases and hit-stop. A clip's peak frame may not match the snap peak.
- **Clip weights are owned by `neo-animation.ts`.** `AnimationAction.crossFadeTo` restarts from full weight, so an interrupted fade popped.

## Alternatives rejected

- Retuning gameplay timings to fit the animation.
- Holding the pose without a freeze.
- A velocity impulse for the lunge.
- A `neo/mesh.glb` layout.
- An unverified full-limb retarget.

## Consequences

- Every landed hit changes combat pacing by the 60 ms freeze.
- Mocap clips at superhuman speeds still skate: `timeScale` is clamped to 2.5.
- The coat is simulated only on the procedural Neo.

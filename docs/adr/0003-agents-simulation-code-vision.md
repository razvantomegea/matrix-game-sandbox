# ADR 0003 — Agents, simulation owner, and Code Vision

Status: Accepted · 2026-12-17

## Context

Phase 3 needs four endless Smith-style Agents, a death/reset loop, and Code Vision (`X`), while keeping ADR 0001's pure-logic + Vitest seams and ADR 0002's character rig / post-processing chain. ADR 0001/0002 deferred Rapier "to Phase 3 ragdolls"; the Phase 3 prompt forbids Rapier, so knockback stays kinematic.

## Decision

- **D-04 Simulation owner:** Extract the fixed-step game state and step order into `src/simulation.ts` (`createSimulation`, `stepSimulation`, `resetSimulation`). `main.ts` keeps DOM, render, audio, and Pointer Lock. Death/reset and Agent↔combat wiring have one owner; headless tests cover parry, freeze/drop, and death without WebGL.
- **D-07 Code Vision:** Add `CodeVisionPass` (own half-res depth pre-pass + layer-1 Agent silhouette pass, optional neo-layer mask in TP) as a post-process stage. No scene material mutation. Blend eases in real time; GTAO is skipped only while blend ≥ 0.999.
- **D-10 Kinematic Agents:** Agents integrate knockback, wall slam (`detectWallSlam`), and capped ballistic leaps over the existing AABB world. No Rapier / ragdolls (re-deferred).
- **Layout:** New `src/agents/` (kebab-case: AI, roster, spawn, motion, leap, render) plus flat `src/code-vision.ts`, mirroring ADR 0002's `src/characters/` precedent.

## Alternatives rejected

- Mutating materials for Code Vision (restore/leak risk; breaks Day/Night IBL).
- Keeping the simulation inside `main.ts` (reset and headless death/parry tests become fragile).
- Rapier for Agent physics (prompt forbids it; AABB kinematics suffice for readable movie combat).

## Consequences

- ADR 0001/0002 "Rapier in Phase 3" is amended: Rapier remains deferred past Phase 3.
- Pass chain is `[renderPass, gtaoPass, codeVisionPass, overlayPass, bloomPass, outputPass, gradePass]`.
- Agents reuse `createHumanoidActor` / `evaluateIncomingHit` / `spawnProjectile` contracts; the temporary street dummy is removed.

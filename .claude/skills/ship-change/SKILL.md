---
name: ship-change
description: >-
  Use when starting a ticket or feature meant to reach merge. Orchestrates
  explore through handoff by complexity without duplicating child skills. Do
  not use for a single isolated phase.
metadata:
  author: Razvan Tomgea
  version: "2.0.0"
  tags: engineering, orchestration, workflow
---

# Ship Change

Sequence the workflow in `AGENTS.md#Workflow`; child skills own every detail. L0/L1 need no orchestration: follow their row directly. Routine chat follows [caveman](../caveman/SKILL.md) (full prose for questions/options, risks, irreversible actions, security, and persisted artifacts).

## L2 significant

1. **Explore:** `explore-system` for the one user action the change touches.
2. **Plan:** `plan-change` question rounds → `SHORT-PLAN.md` saved on disk.
3. **Self-check:** the plan-change readiness gate; open questions go back to round 2.
4. **Accept:** the human accepts the READY plan revision. No acceptance, no code.
5. **Build:** `implement-change` in small tested slices at the agreed seams; distill the plan's lasting ideas into its durable doc target.
6. **Check:** the repo's check command passes; show its output. Failures → `diagnose-bug`.
7. **Review:** `review-change` in implementation mode with fresh context; supply plan, diff, check output.
8. **Fix:** confirm each BLOCKING and IMPORTANT finding against the code first; list each one you reject, with evidence, in the final report. Rejecting a BLOCKING finding needs the human's agreement. Fix the rest, then re-run check. A behavior-changing fix updates the durable doc and gets a final `review-change` on the completed diff. If the second review round still reports a confirmed BLOCKING or IMPORTANT finding, stop and ask the human before fixing further; never report a pass. Delete the finished plan only once review passes.
9. **Handoff:** `engineering-handoff` only for risk domains (`AGENTS.md`).

## L3 architectural

As L2, plus: `PLAN-TEMPLATE.md` instead of the short plan; independent `review-change` in plan mode before acceptance; an ADR in `docs/adr/`; `engineering-handoff` always. `architecture-picture` is optional before planning.

## Rules

- Load each child skill's `SKILL.md` when its step starts; this list is a sequence, not a substitute for them.
- Plan and review phases are documentation-only (`AGENTS.md#Phase boundary`).
- A stop condition or invalidated decision returns to `plan-change` before dependent steps continue.
- Don't impose L2 ceremony on L0/L1 work.
- Correct before small (`AGENTS.md`); a shortcut INTEGRITY's Deviations rule does not permit is BLOCKING at every phase (`review-change`).

## Examples

- **Use:** "Ship the invoice export feature to merge."
- **Do not use:** "Only review this diff" → `review-change`.

---
name: plan-change
description: >-
  Use when asked for any plan, or before nontrivial (L2-L3) implementation.
  Question rounds, then a short (L2) or full (L3) plan; one behavioral home,
  least code. Not for production code.
metadata:
  author: Razvan Tomgea
  version: "2.0.0"
  tags: engineering, planning, design
---

# Plan Change — One Obvious Home for the Feature

## Purpose

Design the smallest readable shape a human can own: one behavioral home, reuse before create, no speculative layers ([SIMPLICITY.md](../implement-change/SIMPLICITY.md)). Prefer plans that delete or merge files over ones that add them. Write for a reader with no conversation history.

Planning is documentation-only (`AGENTS.md#Phase boundary`). If a required fact needs execution, mark the plan BLOCKED and define the investigation. Routine chat follows [caveman](../caveman/SKILL.md) (full prose for interview questions/options, risks, security, and saved plan/decision/ADR docs).

## 1. Discover the actual system

- Restate the real problem behind the request in one line; the asked-for solution may not be it.
- Read the durable `docs/` spec, PRD or doc that owns this behavior first (`AGENTS.md`); then locate the entry point, state owner, business decisions, side effects, dependencies, and current tests.
- Trace **one representative user action** through the current system. Separate observed code from assumptions.
- Record where each fact came from (`path#symbol` at the baseline commit). A third-party API is cited with its installed version and where the signature was read; never plan against a remembered API.
- Find the existing test seams. Use [DEEP-MODULES.md](DEEP-MODULES.md) vocabulary (module, interface, depth, seam, adapter, leverage, locality).

## 2. Play back, then grill in rounds

Before round 1, play back in at most 5 lines: goal, scope, preserved behavior, and KNOWN / ASSUMED / UNKNOWN. Ask the engineer to confirm or correct.

Then resolve material choices in rounds using the frontier format in [QUESTION-BANK.md](QUESTION-BANK.md):

- The **frontier** is every question whose prerequisites are settled. Ask the whole frontier in one round.
- Each question is `❓ Q1 — title: body` followed by `➡️ recommended answer`, worded so "yes" accepts it.
- Looking up facts is your job (a fresh-context subagent when the host supports one). Decisions belong to the human.
- Never empty `OPEN QUESTIONS` by silently converting unresolved behavior into assumptions.

Load [UI-SPEC.md](UI-SPEC.md) when the change has a design, mockup, screenshot, or brand reference.

## 3. Pick the plan shape

| Level | Plan | Why |
|---|---|---|
| L1 | inline, ≤10 lines in chat: home, seams, steps, checks | Cheap and reversible |
| L2 | [SHORT-PLAN.md](SHORT-PLAN.md), one page, saved | You or the same agent implements with the plan's context |
| L3, or implementation handed to a smaller model or another agent | [PLAN-TEMPLATE.md](PLAN-TEMPLATE.md) with IDs and verbatim anchors | The implementer has no context, so the plan must leave nothing beyond syntax to decide |

An explicit request for exhaustive planning uses the full template at any level. Save under the repo's plan location, else `docs/plans/<YYYY-MM-DD>-<slug>.md`; record decision rounds in the plan's Decisions. The plan is temporary: its **Durable doc target** section names the doc that keeps the lasting ideas (existing spec/PRD/doc, else `docs/specs/<slug>.md`) and lists them: behavior, contracts, invariants, behavioral home, key decisions; never steps or code. Implementation distills them there; the plan is deleted once review passes. L3 expects ≥1 ADR in `docs/adr/`.

**Host plan features** (plan mode, a plan sidebar, a prompt hook asking for a short plan or a one-sentence reply) set where the draft goes and when to stop, never the process or the shape. Finish the §2 rounds before writing the host's file, then write the full shape from the table, whatever length the host suggests. The host's file is the saved plan during review; on acceptance, copy it to the location above before the first edit.

## 4. Prefer one cohesive behavioral home

A meaningful feature has **one obvious place** for its central behavior and invariants. Extend an existing owner first (SIMPLICITY rule 9). New code starts as a plain function or module; a class must earn its place through state, lifecycle, transactions, or real multi-method cohesion (rule 1). Existing repository conventions win.

Responsibility map when separation helps: `entry point → adapter if needed → feature owner → external boundary`. It is not a mandate for four files. Prefer a modular-monolith vertical slice (thin cross-cutting skeleton + co-located feature slice, cohesive ~150–400 line modules) over horizontal layer sprawl or a new deployable service unless independent scaling or team ownership demands it. For legacy replacements, prefer incremental Strangler Fig behind an Anti-Corruption Layer with an explicit decommissioning step over a big-bang rewrite. Never automatically create `utils/`, `helpers/`, `factories/`, `strategies/`, or forwarding layers. Keep domain logic framework-independent where that simplifies the design; when a feature owner holds state, plan lifetime, observation, and cleanup.

Challenge the design before writing it:

1. Which ONE module would I open first? Which other files are genuinely necessary?
2. What few operations must a caller understand? Is the module deep (DEEP-MODULES deletion test)?
3. Who owns state, rules, side effects, failure handling?
4. Can a foreseeable requirement change mainly in one place?
5. Does the plan reuse code with the same meaning, generalize shared knowledge at its second instance, and look-alike code only at its third (rules 9–10)?
6. Does this plan write less than the alternatives while staying correct and readable?
7. Does any step work around existing code instead of fixing or extending its owner (INTEGRITY I15)?

## 5. Test seams

Prefer existing seams; use the highest seam that can observe the behavior; fewer is better. Each seam gets one line: what it catches and what it misses. Tests in `implement-change` go only at these agreed seams.

## 6. Readiness

Simulate implementing from the plan alone. Resolve every material "which file / what value / what on failure / how do I know?"

READY only when: `OPEN QUESTIONS` is empty; every existing path, symbol and command is grounded in the baseline; touched non-functional constraints have measurable scenarios (*condition/load → required response → pass/fail threshold*, plus any traded-off attribute); every step has one check; the plan is on disk.

- **L2:** this readiness gate is the author's self-check; then the human accepts. Run `review-change` in plan mode only if the human asks.
- **L3:** independent `review-change` in plan mode; resolve BLOCKING and IMPORTANT before acceptance.

Otherwise the plan is DRAFT or BLOCKED, and a "start" does not accept it: name what is open and ask. Material changes to accepted behavior, ownership, contracts, or rollout reopen affected decisions.

## Troubleshooting

| Failure | Action |
|---------|--------|
| Fact needs execution | BLOCKED only if the design depends on it; else a preflight check with its failure action |
| Frontier stuck | Recommend and wait; never invent product answers |
| Design grows layers | Challenge §4; prefer merge/reuse; cite SIMPLICITY rules 1, 8–9 |

## Examples

- **Use:** "Plan the billing webhook retry feature (L2)."
- **Do not use:** "Just implement it" at L2+ → `ship-change`; coding → `implement-change`.

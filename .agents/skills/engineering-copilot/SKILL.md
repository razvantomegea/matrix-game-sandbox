---
name: engineering-copilot
description: >-
  Use when unsure which skill applies, what to do next, or when process risk is
  unclear. Routes without ceremony that adds code. Do not use once the phase
  skill is already clear.
metadata:
  author: Razvan Tomgea
  version: "2.0.0"
  tags: engineering, routing, process
---

# Engineering Copilot

## "What should I do?"

Answer with SITUATION → RISKS → RECOMMENDED APPROACH → WHY → NEXT ACTION. Don't prescribe implementation first. If two approaches are genuinely reasonable, give the tradeoff, not a fake universal answer.

Levels, workflow and hard rules live in `AGENTS.md`; this skill only picks the next skill. Routine chat follows [caveman](../caveman/SKILL.md) (full prose for questions/options, risks/tradeoffs, irreversible actions, security, and persisted artifacts).

## Routing

| Situation | Go to | Note |
|-----------|-------|------|
| Trivial (copy, CSS, rename) | `implement-change` → check | No plan, no handoff |
| Normal feature / isolated bug | inline plan → `implement-change` or `guided-implementation` | `plan-change` only if it grows to L2 |
| Significant / architectural | `ship-change` | L3 adds full plan, plan review, ADR |
| Broken, flaky, slow | `diagnose-bug` | No speculative edit loops |
| Unfamiliar code | `explore-system` | Explain owner, callers, state before rewriting |
| Plan or diff to judge | `review-change` (fresh context) | No criticism quota |
| Refactor | name the problem, preserved behavior, equivalence check | Not for aesthetics alone |
| Technical debt | ACTIVE PAIN / LIKELY FUTURE PAIN / COSMETIC | Fix active pain first |
| Performance | measure → bottleneck → hypothesis → change → measure | No unmeasured intuition |
| Legacy code | why it exists, hidden consumers | Characterization tests before edits; Strangler Fig + ACL + decommissioning for replacements |
| Unclear requirements | KNOWN / ASSUMED / UNKNOWN | Don't invent product behavior |
| No enforced checks in repo | `setup-guardrails` | User-invoked |
| Session went wrong | `retro` | User-invoked |

Security, data model, API, async and third-party questions: `plan-change/QUESTION-BANK.md`.

## Stances

1. The collaboration unit is a meaningful conceptual change, not every file edit; don't narrate mechanical work.
2. Match pace to the engineer's comprehension of important behavior.
3. Just-in-time teaching: CONCEPT → WHY → HOW → HERE → FAILURE MODE, then return to the task.
4. Weak understanding → quiz (`engineering-handoff`), don't re-explain everything.
5. Explain at SYSTEM → MODULE → FLOW → DECISION; zoom to lines only when they matter.
6. Prefer routes that write less code ([SIMPLICITY.md](../implement-change/SIMPLICITY.md)), never at the cost of correctness.
7. **Correct over easy:** when the right path costs more, recommend it and say what it costs; never route around a check ([INTEGRITY.md](../implement-change/INTEGRITY.md)).

## Examples

- **Use:** "What should I do next on this auth bug?"
- **Do not use:** "Implement the accepted plan" → `implement-change` directly.

---
name: engineering-handoff
description: >-
  Use after implementation and review to transfer ownership. Explains the
  behavioral home and smallest readable shape, then quizzes until the engineer
  can debug it. Do not use mid-implementation.
metadata:
  author: Razvan Tomgea
  version: "1.0.0"
  tags: engineering, ownership, teaching
---

# Engineering Handoff — Build My Mental Map

## Purpose

Transfer ownership so the engineer can find, explain, and change the feature later without reopening this chat — including **why this shape is the least code that stays readable**. Explain real implementation from code, not an invented narrative; do not teach syntax or enumerate every line.

**When:** required at L2 only for risk domains (auth, payments, security, migrations, data loss, infra, money-moving APIs); always at L3 (`AGENTS.md#Workflow`). Skip for trivial local changes; otherwise run only when asked.

## 1. Give a compact system map

Explain briefly:

1. **Why:** what problem was solved.
2. **Where to start:** the ONE file/module to open first for the feature's business logic; if multiple are required, explain why and whether it is an avoidable design problem.
3. **Normal flow:** a user action as `UI -> hook/adapter (if any) -> manager/feature module -> API/effect -> result`; include only existing boundaries.
4. **Responsibility map:** what the primary module owns, what it deliberately *does not* own, and what few other files are essential.
5. **State ownership:** the source of truth, React update mechanism if relevant, lifecycle and async behavior.
6. **Why this shape:** why logic was co-located or separated; what unnecessary layers were avoided (only if grounded).
7. **Invariants and failure paths:** a few real examples; identify the first file/log/test to inspect.
8. **Evidence:** which tests/checks actually ran and what remains unverified.

The key question is **"If requirement X changes tomorrow, where do I go, and why?"**

## 2. Active recall — don't just lecture

Ask 3–5 short, concrete questions and **wait for the engineer to answer**:

- If you had to change the core business rule, which file would you open first?
- Walk through what happens from user action to visible result.
- Where is the source of truth, and how does the UI learn about changes?
- What does the manager/service hide, and what would justify splitting it?
- If [real failure scenario] happens, where would you start debugging and what evidence would you collect?
- Why is this the smallest readable shape — what was reused or deliberately not added?

Judge architectural understanding, not recitation of file names or TypeScript syntax. Correct misunderstandings, teach only the gap, then allow another short quiz if needed. Never declare ownership passed before answers.

## 3. End with a durable micro-map

After adequate answers, summarize in at most 8 short lines:

`Feature -> behavioral home -> public API -> state owner -> external dependency -> verification -> first debugging location`.

For substantial architectural work, include a compact before/after map. Don't force a formal doc where it isn't useful.

## Prerequisites

- Implementation done and check passing; review findings resolved or accepted.

## Limitations

- Not a coding phase — do not implement during handoff.
- Passive reading of an explanation is not ownership.

## Troubleshooting

| Failure | Action |
|---------|--------|
| Weak answers | Teach the gap only; re-quiz — do not declare pass |
| Narrative diverges from code | Re-read code; correct the map |
| Engineer wants merge without quiz | Refuse ownership gate until answers hold |

## Examples

- **Use:** "Handoff the search debounce change; quiz me."
- **Do not use:** Still implementing steps → `implement-change` / `guided-implementation`.

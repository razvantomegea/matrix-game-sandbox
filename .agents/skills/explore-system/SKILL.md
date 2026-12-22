---
name: explore-system
description: >-
  Use when starting meaningful work, entering unfamiliar code, or before
  plan-change. Maps entry points, state, logic, and blast radius without
  writing code. Do not use to implement or refactor.
metadata:
  author: Razvan Tomgea
  version: "1.0.0"
  tags: engineering, exploration, discovery
---

# Explore System

## Purpose

Map what already exists before coding so later work writes **less new code** and reuses the right home. Read/inspect only — no implementation or speculative cleanups. Routine chat follows [caveman](../caveman/SKILL.md) (full prose for questions/options, risks, irreversible actions, security, and persisted artifacts).

## Questions to answer

- Which durable `docs/` spec, PRD or doc owns this behavior? Read it first (`AGENTS.md`).
- What is the entry point?
- Where does state live?
- Where is business logic?
- Where does data come from?
- What calls what?
- What existing pattern solves similar problems?
- What are the relevant boundaries?
- What might this change break?
- What can we reuse or extend instead of creating?
- For brownfield/refactor work: what do recent git churn and co-changed files reveal about hotspots and hidden change coupling?

## Output format

```text
SYSTEM MAP

Entry:
...

Flow:
A → B → C → D

State/data ownership:
...

Relevant files:
...

Existing conventions:
...

Reuse candidates:
...

Important invariants:
...

Unknowns:
...

Likely change surface:
...
```

Prefer repository inspection over assumptions: cite `path#symbol` for each entry, and list anything you did not see in code under Unknowns. Keep the map compact and high-signal.

## Prerequisites

- Repo access; a change intent or unfamiliar area to map.

## Limitations

- The map is not a plan. L2–L3 work, or a request for a plan, goes to `plan-change` next; stop here only when the human asked just for the map.

## Troubleshooting

| Failure | Action |
|---------|--------|
| Cannot find owner | Widen search along call/data paths; record Unknowns |
| Urge to "quick fix" | Stop; finish the map; then route via `ship-change` / `plan-change` |
| Map too large | Narrow to one user action and its blast radius |

## Examples

- **Use:** "Map how checkout calculates tax before we change it."
- **Do not use:** "Fix the tax bug now" without mapping → still explore first if unfamiliar; coding → `implement-change` / `diagnose-bug`.

---
name: audit-agent-setup
description: >-
  Use when resetting agent instructions, reducing token waste, or cleaning
  AGENTS.md / rules / skills. Audits, proposes a minimal structure, waits for
  approval. Do not use for product features.
metadata:
  author: Razvan Tomgea
  version: "1.0.0"
  tags: engineering, audit, agent-setup
---

# Audit Agent Setup

## Purpose

Reset this repository's AI-agent configuration to a minimal, high-signal setup — shrink context, remove redundancy, and preserve human understanding and ownership. Prefer deleting instruction surface over adding it.

## Step 1 — Audit

Inspect all repository-level AI instructions and skills where present: `AGENTS.md`, `CLAUDE.md`, `.cursorrules`, `.cursor/rules/`, `.cursor/skills/`, `.claude/`, `skills/`, `prompts/`, AI-related docs, agent-specific instructions, and duplicated coding conventions.

Also identify inherited/global instructions if they are visible from this environment.

For every instruction or skill, classify it as:

1. ESSENTIAL — repository-specific information agents genuinely need frequently.
2. ON-DEMAND — useful, but should be a skill loaded only when relevant.
3. REDUNDANT — already obvious from the codebase, tooling, formatter, linter, tests, or another instruction.
4. STALE — no longer accurately reflects the repository.
5. LOW-VALUE — costs context/tokens without meaningfully improving output.

Do not modify anything yet.

Show a concise audit.

## Step 2 — Design the minimal replacement

Target architecture:

- `AGENTS.md` — minimal repository map and non-negotiable rules only
- `docs/architecture/` — durable architecture when necessary
- `docs/adr/` — important architectural decisions only
- skills — small task-specific workflows loaded on demand

Permanent AGENTS.md must NOT become a knowledge dump. Prefer references and discoverability. Agents should inspect the repository when information can be reliably discovered.

Canonical workflow skills (user-level or `.agents/skills/`): `engineering-copilot`, `explore-system`, `plan-change`, `implement-change`, `guided-implementation`, `diagnose-bug`, `review-change`, `engineering-handoff`, `ship-change`, `audit-agent-setup`, `retro`, `setup-guardrails`, `caveman`.

## Step 3 — Preserve only what matters

Preserve: commands that cannot be easily discovered, unusual architectural boundaries, critical invariants, important security rules, dangerous operations, required verification commands, and conventions that differ from ecosystem defaults.

Remove generic instructions (write clean code, use good names, follow best practices, generic TypeScript/React advice) unless this repository has a specific non-standard interpretation.

Also flag rules written for an older model, and repeat this audit after a model change:

- Style rules that sacrifice grammar to save tokens; they make replies hard to read.
- Orders to verify, re-run or double-check repeatedly. Keep one definition of done and say when extra checking is worth it.
- Step-by-step instructions where a stated outcome and a way to check it would do.

## Step 4 — Optimize for the workflow

Workflow: the one in `AGENTS.md#Workflow`; don't restate it in the audited repo.

Guardrail check: a repo with **no enforced guardrail** (no git hook and no CI job running its check command) is a finding. The fix is `setup-guardrails`, not more prose. Likewise, a mechanical rule written only as prose (a banned API, an import shape, a suppression ban) is a finding whose fix is a lint rule, hook, or CI job.

Prevent blindly accepting implementation the engineer does not understand. Do NOT interrupt trivial changes with unnecessary process. Use judgment based on complexity and risk.

## Step 5 — Token/context discipline

Keep persistent instructions short; prefer progressive disclosure and repository inspection; load skills only when relevant; never restate information already in context; one phase or responsibility per skill, no overlapping or giant all-purpose skills. Routine chat follows [caveman](../caveman/SKILL.md) (full prose for questions/options, risks, irreversible actions, security, and persisted artifacts).

## Step 6 — Proposed output

After the audit, propose:

1. The new AGENTS.md
2. Files that should be deleted
3. Files that should be shortened
4. Information that should move into docs
5. Skills worth keeping
6. Skills worth removing
7. Missing skills required for the workflow above

**Do NOT write files until the user explicitly approves the proposed structure.**

Goals: high throughput, low token waste, strong engineering ownership, continuous learning, minimal process overhead.

## Prerequisites

- Access to repo-level agent instruction paths listed in Step 1.
- Explicit user approval before writing any proposed structure.

## Limitations

- Audit and proposal only until the user approves.
- Do not expand into product feature work (`ship-change`).
- Do not invent skills that duplicate existing phase skills.

## Troubleshooting

| Failure | Action |
|---------|--------|
| Overlapping skills | Prefer merge/delete; keep one owner per phase |
| User wants edits during audit | Finish proposal first; wait for approval |
| Bloated AGENTS.md | Move on-demand content into skills; keep hard rules only |

## Examples

- **Use:** "Audit our agent setup and propose a thinner AGENTS.md."
- **Do not use:** "Implement login" → `ship-change` / `plan-change`.

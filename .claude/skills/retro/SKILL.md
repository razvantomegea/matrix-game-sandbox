---
name: retro
description: >-
  Use only when the user asks for a retro: review a coding session (this one or
  the one they name) and propose environment improvements, ordered by
  severity. Prefers a check over a rule.
metadata:
  author: Razvan Tomgea
  version: "1.0.0"
  tags: engineering, retrospective, guardrails
---

# Retro

Improve the agent's **environment** for future runs, not the code from this session. Adapted from mattpocock/skills `retro` (MIT, see CREDITS.md). Routine chat follows [caveman](../caveman/SKILL.md) (full prose for questions/options, risks, irreversible actions, security, and persisted artifacts).

## Steps

1. Read the primary sources for the session the user names (default: this one): the conversation, tool calls, diffs, check output.
2. Read the repo's check command, git hooks and CI first, so an existing check that sits unwired or broken is the finding, not a reinvention.
3. Find candidates in these categories:

| Category | Look for |
|---|---|
| **Navigation** | Files that took long to find; a missing pointer that would have saved the search |
| **Automated checks** | A mistake a lint, type, test or hook could have caught; a repo with no guardrail at all (→ `setup-guardrails`) |
| **Standards** | A mechanical rule (banned API, import shape, file location) becomes a lint rule, hook or CI job; only judgement calls go to `review-change` or the repo's standards docs |
| **AGENTS.md bloat** | Lines that change no behavior; rules repeated elsewhere |
| **Tool economy** | Expensive or wasteful tool calls and how to avoid them |
| **Information access** | Logs, services or data the agent could not see |

4. Present the candidates in order of severity. Each: what happened (with evidence), the proposed change, and the exact file it lands in.

Default to building a check over writing a rule. Don't apply changes until the user picks them.

## Examples

- **Use:** "Retro on this session." / "Run a retro on yesterday's migration session."
- **Do not use:** reviewing a diff → `review-change`.

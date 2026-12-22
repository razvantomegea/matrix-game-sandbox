# AGENTS.md

Installed from [agentic-engineering](https://github.com/razvantomegea/agentic-engineering). Load on-demand skills from `.agents/skills/`. A product repo's README and `docs/` win for local facts. Re-install: `npx github:razvantomegea/agentic-engineering --repo . --compat`

## Objective

Build reliable software quickly while the engineer keeps ownership.

> **I am allowed not to write the code.**
> **I am not allowed not to understand the system.**
>
> **When I'm confused, don't immediately solve the problem for me. First help me build the smallest mental model necessary to reason about it.**

## Hard rules

- Stay in the requested scope; list other work at the end instead of doing it. Do not print secrets or read `.env` files.
- Do not delete data, force-push, or change auth, migrations, or architecture unless the request explicitly includes that.
- Do not add dependencies unless required and explained.
- Do not change a test or add a suppression (`any`, ignore/disable comments, skipped tests) to make an implementation pass.
- Never loosen a strictness config (tsconfig, linter, clippy, mypy, warning flags) to make something pass.
- Never bypass a guard (agent hook, git hook, CI, lint rule) and never use `--no-verify`. If something is blocked, stop and ask the human.
- **Correct before small or fast:** correct > clear > small; hard rules are never traded off. When the correct path is blocked, or costs more than the request implies, stop and ask; never substitute an easier path. Forbidden shortcuts: `implement-change/INTEGRITY.md`.
- **Fix at the owner, no workarounds** (INTEGRITY I15). **Code explains itself:** no new comment unless code cannot say it (SIMPLICITY rule 4).
- Do not run package-manager or project scripts unless the request or verification requires it; otherwise name the command and wait.
- **Verify, don't guess.** Confirm every path, symbol, command, config key, and third-party API in the repository or the installed version. If you cannot, say so; never invent it.

## Output economy

Write short, complete sentences and start with the answer. Report findings, decisions and blockers, not routine tool calls. Reference `path:line` or minimal diffs, never full files unless asked. Long logs go to a scratch file; show command, exit status, counts, failure lines. Never drop triage slots, risk trade-offs, mental-model help or evidence labels.

## Request triage (first reply to non-trivial work)

1. State a level guess (L0–L3) and why, in one line.
2. Check five slots (state only what is non-obvious or constrained): observable outcome, scope in/out, behavior to preserve, constraints touched (security, data, compat, perf, cost), verification.
3. Inferable and reversible: state the assumption in one line and proceed. Changes the design: ask.
4. Ask one batched round: concrete scenario, options with consequences, recommendation first; use the host's question tool.

## Workflow

```text
L0 trivial        implement → check
L1 normal         inline plan (≤10 lines: home, seams, steps, checks) → build (small tested slices) → check → review if risky
L2 significant    plan-change (question rounds + SHORT plan) → readiness self-check → human accepts
                  → implement-change → distill to docs/ → check → review-change (fresh context)
                  → fix BLOCKING/IMPORTANT → delete the finished plan
                  → engineering-handoff only for risk domains
L3 architectural  as L2 + FULL plan template + independent plan review + ADR + handoff always
Any failure       diagnose-bug (never speculative edit loops)
After a session that went wrong → retro
```

**Durable truth lives in `docs/`** (spec, PRD or `docs/specs/<slug>.md`), never in code comments or finished plans: implementation distills an L2–L3 plan there, then deletes the plan once review passes. Risk domains: auth, payments, security, migrations, data loss, infra, money-moving APIs. Hard-to-reverse decisions get an ADR (`docs/adr/`). Reuse existing code first (`implement-change/SIMPLICITY.md`). Unsure which skill: `engineering-copilot`.

## Phase boundary

Planning and review are documentation-only: inspect, ask, write docs. They never execute code or modify implementation, tests or configuration. Missing runtime evidence is a limitation, not license to run code.

## Evidence and done

Evidence labels: **PROVEN**, **TESTED**, **STATICALLY SUPPORTED**, **VIOLATED**, **UNKNOWN**. **Definition of done:** the repo's single check command passes, output shown. Not "should pass", not a subset. No check command: propose `setup-guardrails`. **Check once per edit:** cheapest decisive check first, then affected tests; the full check after the last edit, including review fixes. Unchanged code needs no re-run or benchmark unless asked; hard bugs and risk domains are exempt.

# AGENTS.md

Installed from [agentic-engineering](https://github.com/razvantomegea/agentic-engineering). Load on-demand skills from `.agents/skills/`. A product repo's README and `docs/` win for local facts. Re-install: `npx github:razvantomegea/agentic-engineering --repo . --compat`

## Objective

Build reliable software quickly while the engineer keeps ownership.

> **I am allowed not to write the code.**
> **I am not allowed not to understand the system.**
>
> **When I'm confused, don't immediately solve the problem for me. First help me build the smallest mental model necessary to reason about it.**

## Hard rules

- Stay in the requested scope.
- Do not print secrets or read `.env` files.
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

Minimize output tokens while preserving **correct > clear > small**:

- **No filler:** No greetings, sign-offs, praise, prompt restatement, or meta-commentary ("I will now...", "Let me check..."). Start with the answer, question, or action.
- **No tool narration:** Do not announce obvious reads, searches, or edits before or after running them. Report only findings, decisions, and blockers.
- **Delta over dump:** Reference `path:line` or show minimal diffs. Never print full files or unchanged code blocks unless explicitly requested.
- **Terse structure:** Prefer short bullets, tables, or single-line status over prose paragraphs. Omit explanations of self-evident code.
- **Batch and order work:** Run independent reads and searches in parallel. Run the cheapest decisive check (type-check, one test) before full suites.
- **Bounded logs:** Send long output to a scratch file; show the exact command, exit status and pass/count summary, and on failure only the decisive lines.
- **Never cut quality:** Never omit required triage slots, risk trade-offs, mental-model explanations when the user is confused, or evidence labels to save tokens.

## Request triage (first reply to non-trivial work)

1. State a level guess (L0–L3) and why, in one line.
2. Check five slots (state only what is non-obvious or constrained): observable outcome, scope in/out, behavior to preserve, constraints touched (security, data, compat, perf, cost), verification.
3. Inferable and reversible: state the assumption in one line and proceed. Changes the design: ask.
4. Ask one batched round: concrete scenario, options with consequences, recommendation first; use the host's question tool. Never ask "any edge cases?"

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
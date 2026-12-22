---
name: implement-change
description: >-
  Use during implementation, not planning-only or review-only work. Builds
  accepted changes in small tested slices (red-first by default) with least
  code, one behavioral home, and a passing check.
metadata:
  author: Razvan Tomgea
  version: "2.0.0"
  tags: engineering, implementation, simplicity
---

# Implement Change — Correct Code, Minimum Waste

## Purpose

Ship the accepted change with the **least code** that stays correct, verifiable, and readable by a human who did not see this chat. Follow [SIMPLICITY.md](SIMPLICITY.md) for the shape of code and [INTEGRITY.md](INTEGRITY.md) for how the work is done; `review-change` enforces both. Save tokens by cutting repetition, never by hiding uncertainty, skipping checks, or making code cryptic.

## 0. Operating contract

- **The plan is the contract.** L1: the inline plan in chat. L2–L3: the accepted plan **read from disk**, with its acceptance recorded, plus the durable `docs/` doc it targets (absent: create it from the plan's Durable doc target section before review). L0: implement → check. An L2–L3 plan without the `plan-change` template's sections, or not READY, is a summary, not a contract → `plan-change`. So is L1 work that grows to L2.
- **Docs, not comments** (`AGENTS.md`). Spec, rationale and plan notes go into the plan's durable doc target, never inline comments (SIMPLICITY rules 4, 12). Distill the plan into that doc before review; delete the plan file once review passes.
- **Verify, don't guess** (`AGENTS.md`). Import only what the repo or its manifest provides; call third-party APIs as their installed version defines them. If the repo contradicts the plan, follow its stop conditions.
- **Preserve scope.** Don't silently change product behavior, public contracts, state ownership, error policy, or rollout. Material gaps → `plan-change`.
- **Correct before small** (`AGENTS.md`): least code never means less verification. A blocked or costlier correct path → stop and ask (INTEGRITY).
- **Implement; don't re-plan.** Ask only when a missing consequential choice blocks the step.

## 1. Context

1. Read the plan once. For a full template plan, run its preflight (Part B §5) before the first edit. Keep a compact map: step, home, paths, seams, checks.
2. Inspect the owner, direct callers, interfaces, existing tests at the agreed seams. Targeted reads; expand only when evidence justifies it.
3. Read complete functions when snippets would hide control flow or side effects.

## 2. Test loop (one vertical slice per cycle)

For each plan step:

1. **Locate** the edit point; before adding a non-trivial function, type, or constant, run the reuse scan (SIMPLICITY rule 9).
2. **Red** (default for clear specs and always for bug fixes): write one test at an agreed seam that fails for the right reason. Run it and see it fail.
3. **Green:** write only enough code to pass it. No anticipated features. (For exploratory or UI slices, disciplined iterative test-last inside the same small vertical slice is acceptable.)
4. **Repeat** for the next behavior in the step, then run the step's check once and record the result against the step. How much to check: `AGENTS.md#Evidence and done`.

Tests go only at the seams the plan agreed. A new seam is a plan change: ask.

Reject these anti-patterns:

- **Implementation-coupled tests:** mocking internal collaborators (use the real one, an in-process integration test against real routes/schemas/test DB, or a fake; mock only boundaries the process does not own: network, clock, third-party APIs), testing private methods, asserting through a side channel (querying the DB instead of the interface). Tell: the test breaks on a refactor that keeps behavior.
- **Tautological tests:** the expected value is computed the same way the code computes it. Expected values come from an independent source: a literal, a worked example, the spec.
- **Horizontal slicing:** all tests first, then all the code (or all the code first, then all the tests). One small vertical slice at a time → repeat.

**Untested code (L1+; L0 is implement → check):** before changing it, pin the behavior that must stay unchanged with a characterization test at the seam, and add a regression test for the required new behavior; never pin the incorrect behavior being changed. **Properties:** when the repo already has a property-testing library, prefer a property (round-trip, idempotence, invariant) for logic with many inputs. **Coverage** is a signal, never a target.

Keep structural tidying/refactoring in its own step or commit separate from the behavioral change (SIMPLICITY rule 13); `review-change` is read-only and only flags defects for a later `implement-change` pass. When tests are impractical for a step (pure config, generated code), say why and name the check that covers it.

If a command or tool call fails unexpectedly, read the error. Retry once only when it is transient (network, rate limit); otherwise change the approach. A guard that blocks you means stop and ask. If a check fails unexpectedly, establish the cause before another change (`diagnose-bug` if stuck). Never weaken a test, loosen a strictness config, or add a suppression to make it pass ([INTEGRITY.md](INTEGRITY.md)).

## 3. One obvious behavioral home

Existing conventions win. Keep a feature's rules, invariants, validation, transitions and failures close when cohesive. Extend an existing owner with a small public API; new code starts in its simplest form (rule 1). Every new file must repay its navigation cost. Aim for cohesive modules (~150–400 lines) split along real responsibilities—no god managers, 20-line micro-files, pass-through adapters, or unrelated refactors.

Framework adapters handle UI, transport, scheduling, or lifecycle; one explicit state owner with reliable observation and cleanup.

## 4. Communication

Follow [caveman](../caveman/SKILL.md) by default for routine progress; use full sentences for questions/options, design decisions, risks, irreversible actions, and security. Durable artifacts (code, tests, comments, docs, commits) stay fully readable (SIMPLICITY rule 7).

| Kind | Example |
|------|---------|
| Terse | "S-03 is done and the `SearchManager.search` sequence guard passes. Next: wire the hook." |
| Full | "This migration drops `legacy_token`. Rows cannot be restored automatically. Confirm before I run it." |

## 5. Self-review before done

1. **Behavior** matches the plan, invariants, failure paths, recorded deviations?
2. **Navigation:** one obvious home; can a fresh reader follow the normal flow top-to-bottom (rule 2)?
3. **State:** source of truth, lifetime, concurrency, cleanup?
4. **Simplicity:** can any added file, wrapper, or option be removed without loss?
5. **Reuse:** each non-trivial new symbol searched (rule 9); no inlined domain values the repo externalizes (rule 10)?
6. **Scope:** unrelated files intact; no new suppressions or loosened configs? Durable doc updated; no new comment beyond SIMPLICITY rule 4's exceptions?
7. **Integrity:** no INTEGRITY item I1–I15 outside its Deviations rule?

## 6. Done

Done means the repo's check command passes and its output is shown (`AGENTS.md#Evidence and done`). Report:

- **Changed:** behavioral home + one-line normal flow.
- **Why:** material choices or plan deviations.
- **Reuse:** "called `X`", "extended `X`", or "new — searched <paths>".
- **Verified:** the check command and its output, with evidence labels for important invariants.
- **Shortcuts:** `none`, or each deviation INTEGRITY permits, with the human's approval.
- **Remaining:** risks and anything not run, with reasons.

## Examples

- **Use:** "Implement the accepted plan for search debounce."
- **Do not use:** "Review this PR" → `review-change`; "What should we build?" → `plan-change`.

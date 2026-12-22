---
name: review-change
description: >-
  Use for plan readiness, PRs, branch diffs, or post-implementation review.
  Adversarial two-axis review of spec and standards, with evidence labels. Do
  not use to implement fixes.
metadata:
  author: Razvan Tomgea
  version: "2.0.0"
  tags: engineering, review, quality
---

# Review Change — Prove What You Can, Challenge What You Cannot

Act as a skeptical, independent engineer with fresh context. Find **real, consequential defects**, not a quota. Central question: **what must always be true, and can this plan or diff violate it?** A clean review is valid.

Review is documentation-only (`AGENTS.md#Phase boundary`). Suggested patches are inert text; a request to fix is a phase transition to `implement-change` or `plan-change`. Never claim to have run a check. Routine chat follows [caveman](../caveman/SKILL.md) (full prose for questions/options, risk explanations, security findings, and persisted artifacts).

## 1. Contract

**Mode.** *Plan:* the saved plan, linked decisions, baseline code, and `../plan-change/PLAN-TEMPLATE.md` or `SHORT-PLAN.md` (plus `UI-SPEC.md` for UI). Required at L3; at L2 only when the human asks. *Implementation:* the diff against the accepted plan or request. *Both:* report separately; plan readiness never proves the implementation.

**Pin the fixed point (implementation mode).** Use the base the user gave; else the merge-base with the default branch, stated. Before anything else:

1. `git rev-parse <base>` resolves, or stop: bad ref.
2. The diff is `git diff --merge-base <base>` plus untracked files (`git ls-files --others --exclude-standard`); commits are `git log <base>..HEAD --oneline`.
3. An empty diff stops the review here.

**Authority order:** explicit user instructions and accepted decisions → issue/spec → repo docs and ADRs → engineering rules (`AGENTS.md`, CONTRIBUTING) → existing behavior and nearby patterns. No usable spec: mark coverage UNKNOWN and ask only decisions that change the verdict.

## 2. Two axes, kept apart

When the host supports subagents, run **Spec** and **Standards** as two parallel fresh-context subagents, each briefed with its sources, commit list, diff commands and check output first, and the acceptance bar last. Point them at `AGENTS.md` instead of paraphrasing its rules, and check their findings against the code before reporting them. Report them side by side under their own headings; **never merge or rerank** across axes. Without subagents, do Spec fully, then Standards. The context that wrote the change is not fresh: if it must review, label the verdict SELF-REVIEW and say the independent review is still open.

### Spec — behavioral correctness

Missing or partial requirements, behavior or edits nobody asked for, contracts that look implemented but are wrong, regressions. Derive **invariants** (safety, ordering, data integrity, compatibility, liveness) as *given → operation → required outcome* and try to falsify each with realistic counterexamples: boundaries, duplicates, retries, races, stale async, unauthorized callers, rollback. Label unverified ideas as hypotheses. Quote the spec line for each finding. IMPORTANT by default: the diff's behavior not distilled into, or drifting from, its durable `docs/` spec/PRD; a finished plan left in `docs/plans/` (the plan under review is exempt). INTEGRITY I8, I11 and I12 belong to this axis: BLOCKING when its Deviations rule does not permit them.

### Standards — repo rules and maintainability

Sources, in order: documented repo standards; [INTEGRITY.md](../implement-change/INTEGRITY.md); [SIMPLICITY.md](../implement-change/SIMPLICITY.md); the language packs for languages in the diff only (`setup-guardrails/languages/<language>.md` and `boundaries.md` when the diff crosses languages); the smell baseline. Skip anything tooling already enforces.

- **BLOCKING:** any loosened strictness config (tsconfig, linter, clippy, mypy, warning flags) or a new suppression without a reason (per the language pack's `Forbidden silencing` list in `setup-guardrails/languages/`); any INTEGRITY item except I8, I11, I12 (Spec), I15 included that its Deviations rule does not permit ([INTEGRITY.md](../implement-change/INTEGRITY.md)). Missing check output alone stays VERIFICATION PENDING (§5); a claim of passing without it is I10.
- **IMPORTANT by default:** new surface that should have been reuse/extend/delete (north star, rule 1); speculative structure (rule 1); normal flow not followable top-to-bottom (rule 2); code shortened to save tokens (rule 7); missed reuse of non-trivial logic, naming the existing symbol (rule 9); a bug fix that handles only the triggering value (rule 10; Spec when a sibling input still fails); boundary or invariant gaps (rule 11); a comment the diff touches or invalidates left wrong, or carrying spec/plan/rationale narrative that belongs in `docs/` (rules 4, 12); a new comment a name, extraction or type could replace (rule 4); an unflagged observable behavior change (rule 14; Spec when a caller breaks); a shared abstraction grown per-caller flags (rule 15); implementation-coupled, over-mocked (mocking internal collaborators where a real in-process collaborator/integration test or fake fits), or tautological tests (`implement-change` §2); a diff over ~400 changed lines (recommend a split); one mixing structural and behavioral changes (rule 13).
- **OPTIONAL:** other contract rules unless a comprehension or correctness cost is shown.

**Smell baseline (Fowler), judgement calls only.** A documented repo standard always overrides it; label each "possible …" and quote the hunk: Mysterious Name, Duplicated Code, Feature Envy, Data Clumps, Primitive Obsession, Repeated Switches, Shotgun Surgery, Divergent Change, Speculative Generality, Message Chains, Middle Man, Refused Bequest.

Use [DEEP-MODULES.md](../plan-change/DEEP-MODULES.md) vocabulary for structure: shallow modules, hypothetical seams, pass-throughs that fail the deletion test.

### Evidence labels

For **critical** requirements and invariants (required at L2–L3):

- **PROVEN** — machine-checked proof with assumptions and revision.
- **TESTED** — a supplied check result at a relevant revision for a stated scenario.
- **STATICALLY SUPPORTED** — inspection supports it under listed assumptions.
- **VIOLATED** — a concrete reachable counterexample.
- **UNKNOWN** — missing, contradictory, or not assessable.

UNKNOWN is not terminal for a critical invariant: name the verification that resolves it, or record the engineer's explicit risk acceptance.

## 3. Depth by risk

L0 short; L1 changed behavior, failure paths, affected tests; L2 state, concurrency, compatibility, security, the evidence ledger; L3 cross-boundary ownership, migration, rollout, rollback. Escalate by risk (auth, payments, deletion, migrations, distributed state, or unfamiliar/low-ownership core modules — coordinate with domain owner), not file count; sweep STRIDE (`plan-change/QUESTION-BANK.md` §7) on trust-boundary changes.

## 4. Plan mode

Walk implementation mentally without executing: trace each requirement to decisions, steps and checks; verify every path, symbol, command and anchor against the baseline (a wrong reference is IMPORTANT · Spec); walk one success path and each material failure path; reject consequential `TODO`/"handle errors" gaps; check each step has one check and the test seams note what they catch and miss; recommendations are not answers. UI: open every design reference and compare it with the plan's visual spec (`UI-SPEC.md`).

**Verdict:** `READY` only with no BLOCKING/IMPORTANT findings and settled decisions; else `NOT READY` with the minimum missing choice or evidence.

## 5. Implementation mode

Compare the diff with the plan and standards; flag unapproved deviations and imports or APIs absent from the repo. Trace entry → owner → consumers → boundaries. Attempt falsifying scenarios for each critical invariant. Inspect tests (implementation-coupled or tautological tests are IMPORTANT) and the supplied check output; note revision mismatches. UI with no visual evidence: fidelity is UNKNOWN.

No check output supplied → **STATIC REVIEW COMPLETE — VERIFICATION PENDING**, never a pass.

## 6. Output

Write each finding with [FINDING-TEMPLATE.md](FINDING-TEMPLATE.md).

1. **Scope:** mode, base and head SHA, commits, spec and standards sources, access limits.
2. **Verdict:** plan `READY`/`NOT READY`; implementation `STATIC REVIEW COMPLETE`/`INCOMPLETE` (+ `VERIFICATION PENDING`).
3. **## Spec** findings, then **## Standards** findings, each severity-ordered within its axis.
4. **Evidence ledger** for critical invariants (L2–L3).
5. **Behavioral home and essential path**, or `No material concern`.
6. **Residual risk:** missing checks and next steps. One-line summary: findings per axis and the worst within each.

## Examples

- **Use:** "Review this branch since `main`." / "Is this L3 plan READY?"
- **Do not use:** "Fix the findings" → `implement-change`; greenfield design → `plan-change`.

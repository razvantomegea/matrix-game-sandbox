---
name: diagnose-bug
description: >-
  Use when behavior is broken, flaky, wrong, throwing, or slow. Builds a red
  feedback loop, then tests ranked hypotheses instead of
  speculative edit-refresh cycles. Not for greenfield features.
metadata:
  author: Razvan Tomgea
  version: "2.0.0"
  tags: engineering, debugging, diagnosis
---

# Diagnose Bug

Find the root cause with evidence before writing a fix, then fix the **class** with the least readable code that covers it ([SIMPLICITY.md](../implement-change/SIMPLICITY.md) rule 10). Prohibit: edit → refresh → edit again → pray. Routine chat follows [caveman](../caveman/SKILL.md) (full prose for questions/options, risks, irreversible actions, security, and persisted artifacts).

## 1. Feedback-loop gate

No hypothesis until there is **one command, already run once**, that is:

- **Red-capable:** it drives the bug's code path and asserts the user's exact symptom, not "didn't crash".
- **Deterministic:** same verdict every run (flaky bugs: a pinned, high reproduction rate).
- **Fast:** seconds, not minutes.
- **Agent-runnable:** no human in the loop.

Ways to build it, roughly in order: failing test at a seam, HTTP script, CLI with a fixture diffed against known-good output, headless browser script, replayed captured trace, throwaway harness, property/fuzz loop, bisection harness, differential run old vs new. If you cannot build one, stop, list what you tried, and ask for access, a redacted artifact, or permission to instrument.

## 2. Minimise

Cut inputs, callers, config, data and steps one at a time, re-running the loop after each cut. Done when every remaining element is load-bearing.

## 3. Hypothesise, then loop

Write **3–5 ranked, falsifiable hypotheses** ("if X, then changing Y makes it disappear") and show them to the user before testing any.

```text
OBSERVATION / EXPECTED / ACTUAL
LOOP COMMAND (and its red output)
HYPOTHESES (ranked)
1.
2.
3.
EXPERIMENT → RESULT → UPDATED HYPOTHESES
ROOT CAUSE
FAILING TEST (red output)
FIX (green output)
```

Do not modify production code until evidence supports a root cause, unless the edit is an intentional diagnostic experiment.

- Tag every temporary log `[DEBUG-xxxx]` (one random tag per session) so a single grep removes them all before done.
- Redact secrets in everything shown: write `<REDACTED>`. Quote only the lines that carry the signal.

## 4. Fix the class, not the case

- The fix handles every input that shares the root cause. A guard tests the property that is wrong (`amount < 0`), never only the value that failed (`amount === -1`) unless that value is the whole class.
- Forbidden: a special-case branch for one input when the cause is shared logic; suppressing the error for that case; a null check at the one crashing call site while other call sites still mishandle null ([INTEGRITY](../implement-change/INTEGRITY.md) I1, I12).
- **Fix at the owner.** The fix lands in the module that owns the broken logic, not in a caller that works around it ([INTEGRITY](../implement-change/INTEGRITY.md) I15). When the owner is third-party, stop and ask before any workaround.
- **Red-first regression test:** once the root cause is confirmed and before writing the fix, add a failing test at the correct seam (or extend the §1 loop test) and run it to verify it fails for the right reason. When the cause is shared logic, include at least one input from the class that was not the original trigger; when the class genuinely has one case, say why in one line. Then implement the fix so the test passes.
- **No correct seam exists** for a regression test: report that as a finding; don't force a test past the interface.
- Covering the class needs changes outside scope: report it; don't widen silently.
- A fix that is itself L2–L3 (changes a contract, state ownership or data) needs a `plan-change` plan before the edit; the diagnosis is its evidence, not its replacement.

## 5. Stop gate

After two consecutive experiments with no useful progress, or when the next step would be a speculative production edit, stop and report the hypotheses, the evidence gathered, and the next experiment needed. Never re-run a flaky loop until it happens to go green, or add retries or sleeps to hide it (I13).

## Completion

Root cause; the failing regression test (red→green) and what class it covers; the fix and why it covers the whole class; the loop command now green; `[DEBUG-` grep returns nothing; a `Shortcuts:` line (`none`, or each deviation INTEGRITY permits, with its approval); what remains unverified.

## Troubleshooting

| Failure | Action |
|---------|--------|
| No red-capable command | Don't hypothesise; build the loop or ask for access |
| Fix only matches the trigger value | Reject; generalize to the class (rule 10) |
| Flaky / timing | Raise the reproduction rate before editing |

## Examples

- **Use:** "Checkout throws when the cart is empty — diagnose before fixing."
- **Do not use:** "Add a new payments provider" → `plan-change`.

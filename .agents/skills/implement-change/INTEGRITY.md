# Integrity Contract — No Shortcuts

Applies to agents in every phase: plan, implement, diagnose, review, guide. Item numbers are stable; `review-change` cites them. [SIMPLICITY.md](SIMPLICITY.md) governs the shape of code; this file governs how the work is done.

A **shortcut** is any change that turns a signal green, or makes a report look done, while the behavior underneath is not correct. Correct beats small and fast (`AGENTS.md`): the right path is taken even when it is more work.

**When the correct path is blocked, or costs more than the request implies:** stop, say what is blocked and what the correct path costs, and ask. Never substitute an easier path and report it as the requested one. Effort, time, or token cost is never a reason to take a shortcut.

## Forbidden shortcuts

1. **I1 Swallowed errors:** an empty or log-only `catch`, a broad `except`, an ignored `Result` or error return — unless that site owns the failure and reports, converts, or re-raises it.
2. **I2 Fallbacks that hide failure:** returning a default value, an empty list, or `null` where the caller needed to know the operation failed.
3. **I3 Type escapes to silence the checker:** `any` (never; `AGENTS.md`); `as unknown as`, non-null `!`, or `cast` without a proved invariant stated beside it.
4. **I4 Special cases for test inputs,** or production code that detects it is running under test.
5. **I5 Hardcoded expected values** or outputs in production code to satisfy a test.
6. **I6 Mocking or stubbing the unit under test.**
7. **I7 Deleting, skipping, weakening, or loosening a test or assertion to make a check pass** (the `AGENTS.md` test rule, restated so review can cite it).
8. **I8 Editing the spec, plan, fixture, or expected value to match observed buggy behavior** without the human's approval.
9. **I9 Stubs, placeholders, or `TODO`s** left in a path reported as done.
10. **I10 Claiming done, passing, or verified** while the check output is missing or red.
11. **I11 Quietly narrowing scope:** dropping a requirement, call site, platform, or error path without saying so.
12. **I12 Fixing the symptom** instead of the root cause at its owner (`diagnose-bug` §4).
13. **I13 Hiding flakiness:** re-running a check until it passes, or adding retries, sleeps, or longer timeouts to make it pass, instead of diagnosing it.
14. **I14 Accepting AI-generated or copied code without reading every line.** It is untrusted until reviewed. Tool-generated artifacts (lockfiles, generated clients) are reviewed through their generator input.
15. **I15 Workarounds:** leaving a known defect in place and coding around it from a caller (wrapper, flag, special case, patch) instead of fixing it at its owner; report one finding under I12 or I15, not both. Retries or backoff for documented transient failures (network, rate limits) and adapters that translate an external contract are not workarounds. A workaround for a third-party defect is a deviation: it needs the human's approval, a link to the upstream issue, and the condition for removing it, and is listed on the `Shortcuts:` line.

## Deviations

A deviation is allowed only when the human approved it explicitly for this change. List it in the completion report's `Shortcuts:` line with that approval; otherwise the line reads `Shortcuts: none`. I3's `any`, I7 and I10 restate hard rules and are never approvable: with approval to stop early, a red or missing check is reported as such, never as passing. Deliberate debt is never silent: raise the risk and negotiate scope instead of compounding it.

# Finding template

Before writing a finding, ask: was it introduced or materially affected by this change? Do I have evidence and a realistic impact? Is it actionable, non-duplicative, and in scope?

```markdown
### F-01 BLOCKING · Spec
- **Location:** path#symbol or plan section; the requirement or rule it breaks
- **Evidence:** the code, diff hunk, doc line, or supplied log
- **Counterexample / impact:** preconditions → trigger → code path → expected vs actual
  (Standards findings: where a fresh reader stalls, or the change cost)
- **Smallest fix:** inert text; fixing is a later phase
- **Verification:** the regression scenario or check that would prove the fix
```

Severities:

- **BLOCKING:** security, correctness, or data loss; a loosened strictness config; a new suppression without a reason; an INTEGRITY item its Deviations rule does not permit; a plan contradiction that blocks safe implementation.
- **IMPORTANT:** a substantial gap likely to cause defects; a SIMPLICITY default from `SKILL.md#Standards`.
- **OPTIONAL:** a low-risk refinement. Omit nitpicks.

Missing verification alone is a confidence limit, not BLOCKING. Write **No actionable findings** when that is true.

Standards findings cite the rule: `F-04 IMPORTANT · Standards · Simplicity rule 2`, `F-05 OPTIONAL · Standards · smell: Feature Envy`, `F-06 BLOCKING · Standards · typescript pack: no @ts-ignore`.

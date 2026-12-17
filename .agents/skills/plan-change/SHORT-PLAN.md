# Short plan (L2 default, one page)

Use when you, or an agent sharing this context, will implement. Hand-off to a smaller model or another agent, or L3: use [PLAN-TEMPLATE.md](PLAN-TEMPLATE.md) instead. Cite existing code as `path#symbol` at the baseline commit; mark new things `new`.

```markdown
# <Title>

Baseline: <commit> · Level: L2 · Status: DRAFT | READY | ACCEPTED <date>

## Outcome
<observable result a user or caller sees when this is done>

## Preserve
- <behavior, contract or API that must not change>

## Constraints (if touched)
- <condition/load [normal or degraded] → required response → pass/fail threshold; traded-off attribute>

## Decisions
- D-01 <choice> — <why>; <cost>   (answered by <human>, <date>)

## Behavioral home
<the ONE module to open first> — owns <rules/state>; does not own <x>.
Other files touched: <path — why each is necessary>

## Test seams
- <seam (existing|new)> — catches <x>; misses <y>
(prefer existing seams, the highest seam that observes the behavior, fewer is better)

## Steps
1. <step> — check: <one command or observation>
2. ...
N. Distill into the durable doc target — check: the target doc states the Keep list

## Open questions
- (empty before READY)

## Durable doc target
<existing docs/ spec, PRD or doc, else docs/specs/<slug>.md>
Keep: <behavior, contracts, invariants, behavioral home, key decisions; never steps or code>
Final step: distill these into the target before review; delete this plan once review passes.
```

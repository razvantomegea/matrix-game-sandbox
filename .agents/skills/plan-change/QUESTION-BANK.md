# Planning interview coverage

Use this as a coverage guide, not a questionnaire to dump verbatim. Inspect the repository first, specialize questions to the actual change, and ask every relevant unresolved choice. There is no fixed question or round limit. Do not ask already answered questions or irrelevant hypotheticals to inflate the count.

Inspection is read-only (`AGENTS.md#Phase boundary`).

## Round format

The **frontier** is every question whose prerequisites are already settled. Ask the whole frontier in one round; a question that depends on another still open this round waits for the next. Order by downstream impact (behavior, ownership, contracts before polish).

```text
❓ Q1 — <title>: <concrete scenario: actor, action, input, timing, observed path#symbol>. Options with one consequence each.

➡️ <recommended answer, worded so "yes" accepts it, plus its cost>
```

Facts are the agent's job: look them up (a fresh-context subagent when the host has one); never ask the engineer to locate code. When several sources describe the change (ticket, spec, design), list where they disagree; ask which wins unless documented precedence or an earlier answer settles it. Decisions are the human's: put each to them and wait. A recommendation or silence is not an answer.

**Bad:** "Any edge cases?"
**Good:** see the example below.

After each round, record answers and reasons, update the draft, and recompute the frontier. Track each item as answered, repository-verified, open, or not applicable with a reason. Done when the frontier is empty and the engineer confirms shared understanding.

Example (illustrative names; replace with inspected paths):

> ❓ **Q7 — Retrying a save after a timeout.** The server may have saved the record even though the browser received no response. If the user presses Save again, should it retry the same operation or create a new one? A: reuse an operation ID, preventing duplicates but requiring server support. B: create a new operation, simpler but allowing duplicates. This determines the save contract, retry state in the feature owner, and a test that simulates a committed request with a lost response. 
>
> ➡️ Reuse the operation ID (A); duplicates are unacceptable for this form, and changing the form starts a new operation.

## 1. Outcome, scope, and actors

- Who uses this capability, in which role, and what exact action starts it? What outcome solves their problem?
- What should happen in one concrete successful example, including visible output and persisted result?
- What is explicitly excluded? Which current behavior must remain unchanged?
- Which requirements are mandatory versus optional? What observable result makes each one accepted?
- Are there different rules for anonymous users, owners, administrators, or other roles?
- Are there constraints on delivery, supported platforms, dependencies, accessibility, or operating cost?

## 2. Domain rules and input/output examples

- What do ambiguous terms mean? What is the source of truth for each value?
- For each input, what type, format, range, unit, timezone, precision, default, and null/empty meaning apply?
- What happens at boundary values, with duplicates, whitespace, invalid combinations, or missing data?
- In what order do rules apply? When two rules conflict, which wins and why?
- Which concrete before/after examples distinguish the intended rule from plausible alternatives?
- Must rounding, ordering, filtering, or normalization happen before validation, storage, or display?

## 3. User journey and presentation

- What are the initial, loading, empty, success, validation-error, unavailable, and permission-denied states?
- What remains editable while work is in progress? What happens on repeated clicks or keyboard submission?
- What feedback appears, where, with what wording, and when does it disappear?
- On cancel, back, navigation, refresh, or reopening, which state survives and which is discarded?
- What keyboard/focus, screen-reader, responsive, localization, or offline behavior is required?
- Is the UI optimistic or confirmed by the server? On failure, what is restored and what can the user retry?

### Visual fidelity

When a design, mockup, screenshot, or brand reference exists, also use the questions in [UI-SPEC.md](UI-SPEC.md).

## 4. Behavioral home, state, and lifecycle

Inspect existing ownership before asking design questions. Present concrete options grounded in current code.

- Which existing feature owner should contain the rule, and why is extending it sufficient or insufficient?
- What is the smallest public API callers need? Which decisions remain private?
- Who owns each mutable value? What is derived rather than stored? Which invariants must always hold?
- When is an instance created, reused, reset, and disposed? What scope isolates users, tabs, requests, or feature instances?
- How do subscribers observe changes? For React, how are snapshot stability, subscription cleanup, and rerenders guaranteed?
- Which boundaries genuinely hide independent complexity? Can a proposed wrapper or file be omitted?

## 5. Contracts, persistence, and compatibility

- What exact request/response shapes and error variants cross each boundary? Which existing consumers must still work?
- Where are validation and authorization enforced? What can the client safely assume about the server?
- Which entity owns data? What constraints, nullability, uniqueness, and deletion rules apply?
- Are writes transactional? What concurrent write anomalies (lost updates, write skew, locking/versioning), partial-write repairs, durable multi-step workflows, or clock/ordering assumptions apply?
- Are schema changes, backfills, cache invalidation, or API version changes necessary? What deployment order preserves compatibility?
- How should existing records behave when newly required data is absent? Can older clients still read/write safely?

## 6. Timing, concurrency, and failure

- What if request A starts first but returns after request B? Which response is allowed to change state?
- What if the user changes input, navigates away, or switches account while work is pending?
- Which operations can overlap? Are they queued, cancelled, deduplicated, rejected, or allowed concurrently?
- What happens after timeout, cancellation, rate limiting, provider outage, malformed response, or partial success?
- Which errors are retryable? What retry count, backoff with jitter, timeout, idempotency scope, circuit breaker/degraded fallback, and bulkhead/queue bounds apply to remote dependencies?
- What recovery is automatic versus initiated by the user? What data or intent must survive a retry?

## 7. Security, privacy, performance, and operations

- Which trust boundaries and permissions apply to each action? For risk domains or trust-boundary changes, sweep **STRIDE**: Spoofing (AuthN), Tampering (integrity/signatures), Repudiation (immutable audit trail), Information Disclosure, DoS (rate/payload/queue limits), and Elevation of Privilege (AuthZ).
- Could input, logs, errors, analytics, or cached data expose sensitive values? What must be omitted or redacted?
- What are the expected data sizes, request rates, latency needs, and resource/cost limits? Express touched NFRs as measurable scenarios (*condition/load [normal or degraded] → required response → pass/fail threshold*, plus traded-off attributes) and cite supporting evidence.
- Expected call volume, unit cost, and ceiling for third-party/paid/data-heavy paths — what happens when the ceiling is hit?
- What production signal (high-cardinality structured event/trace correlation fields, metric, SLO burn-rate alert, or user-visible symptom) shows success vs failure, and who watches it?
- Is rollout immediate or staged? Who enables the feature, and what signal triggers stopping or reverting?
- Can rollback restore code and data safely? Which effects are irreversible, and what recovery is required?

## 8. Verification and handoff

- What concrete fixtures and expected outputs demonstrate each requirement and invariant?
- Which failure and timing scenarios need automated checks? Which checks must exercise real boundaries rather than mocks?
- Which existing tests protect behavior that must remain unchanged?
- What commands, working directory, prerequisites, and expected outcomes let another implementer reproduce verification?
- If an external service or credential is unavailable, what can be checked locally and what remains unverified?
- What remaining decision would a new implementer otherwise have to make? Resolve it before marking the plan READY.

## Completion sweep

For every applicable topic, confirm there is a recorded answer, verified fact, or explicit delegated choice. Record meaningful exclusions with their reasons. Revisit affected topics after a changed answer. Stop when coverage is complete, not when a predetermined number of questions has been asked.

# Deep modules vocabulary

Adapted from mattpocock/skills `codebase-design` (MIT, see the repository's CREDITS.md). Use these words exactly when designing or reviewing structure.

| Term | Meaning |
|---|---|
| **Module** | Anything with an interface and an implementation: a function, class, package, or slice. Scale-agnostic. |
| **Interface** | Everything a caller must know to use it correctly: types, invariants, ordering, error modes, config, performance. |
| **Depth** | Behavior a caller can exercise per unit of interface learned. Deep = small interface, lots behind it. Shallow = interface nearly as complex as the implementation. |
| **Seam** | Where behavior can be altered without editing in that place; where the interface lives and where tests go. |
| **Adapter** | A concrete thing that fills a seam (a Postgres repo, an in-memory fake). A role, not a size. |
| **Leverage** | What callers get from depth: one implementation pays back across many call sites and tests. |
| **Locality** | What maintainers get from depth: change, bugs and verification concentrate in one place. |

## Tests

- **Deletion test.** Imagine deleting the module. If complexity vanishes, it was a pass-through; if it reappears across callers, it earns its keep.
- **The interface is the test surface.** Callers and tests cross the same seam. Needing to test past the interface means the module is the wrong shape.
- **One adapter is a hypothetical seam; two adapters make a real one.** Don't add a seam unless something actually varies across it.
- **Depth is a property of the interface.** A deep module may be built from small private parts; they just aren't part of its interface.

## Designing for testability

- Accept dependencies; don't construct them inside.
- Return results; push side effects to the edge.
- Fewer methods, simpler parameters, more hidden inside.

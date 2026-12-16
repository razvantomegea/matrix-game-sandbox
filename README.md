# Matrix Sandbox

First-person, rainy, procedurally generated night-time Manhattan. Phase 1: movement, flight, Bullet Time. No combat.

## Run

```sh
pnpm install
pnpm dev         # Vite dev server (stats overlay shows median FPS)
pnpm check       # tsc --noEmit && biome check . && vitest run src --passWithNoTests
pnpm build
pnpm test:e2e    # Playwright smoke tests against built dist/ (requires chromium)
pnpm prerelease  # pnpm check && pnpm build && pnpm test:e2e
```

## Controls

| Input                        | Action                                    |
| ---------------------------- | ----------------------------------------- |
| Click JACK IN                | Start (Pointer Lock + audio). Esc pauses. |
| WASD / mouse                 | Move / look                               |
| Shift                        | Sprint; supersonic in flight              |
| Space                        | Jump; wall-jump during a wall-run         |
| Space, Space (within 280 ms) | Toggle flight                             |
| Space / C (flight)           | Ascend / descend                          |
| Q or CapsLock                | Bullet Time                               |
| H                            | Show or hide controls                     |

Behavior, contracts and decisions: [docs/specs/matrix-sandbox.md](docs/specs/matrix-sandbox.md).

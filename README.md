# Matrix Sandbox

Rainy, procedurally generated night-time Manhattan. Phases 1–3: movement, flight, Bullet Time, combat, Agents, death/reset, Code Vision.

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
| C (not flying)               | Stunt: slide, roll, sweep, flip or twist  |
| K                            | Switch hero                               |
| Q or CapsLock                | Bullet Time                               |
| LMB / F or MMB / RMB         | Punch / kick / guard-parry                |
| E (with Bullet Time)         | Freeze bullets in the forward cone        |
| X                            | Code Vision                               |
| V / N / R / G                | Camera / Day-Night / Rain / Color grade   |
| T (dev builds)               | Nearest Agent 3-round burst               |
| H                            | Show or hide controls                     |

A `public/models/neo.glb` drop-in appears on the second hero (press `K`).

Code is MIT licensed (`LICENSE`); third-party assets keep their own licences.

Behavior, contracts and decisions: [docs/specs/matrix-sandbox.md](docs/specs/matrix-sandbox.md).

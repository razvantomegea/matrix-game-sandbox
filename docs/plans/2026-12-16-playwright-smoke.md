# Playwright browser smoke tests

Baseline: `3264ffc` (+ uncommitted `prerelease` script in `package.json`) on `main`, 2026-12-16 · Level: L2 · Status: **ACCEPTED** (engineer-accepted 2026-12-16)

## Outcome

- Running `pnpm test:e2e` launches headless Chromium against the built `dist/` bundle (`vite preview`) and verifies three real-browser scenarios:
  1. **WebGL2 boot:** page loads with zero `pageerror` / `console.error`, zero external network requests, `#start-screen` and `#jack-in` visible, `#hud` hidden, `#game` canvas sized (> 0×0), and at least two `requestAnimationFrame` ticks complete with WebGL2 active.
  2. **No-WebGL2 fallback:** when `getContext('webgl2')` returns `null`, `#jack-in` is hidden, `#start-screen` stays visible, and `#start-message` displays `"WebGL2 is required"`.
  3. **Pointer Lock refusal:** when `requestPointerLock()` rejects, clicking `#jack-in` displays `"Pointer Lock was refused. Click JACK IN to try again."` and keeps `#start-screen` visible and `#hud` hidden.
- Running `pnpm prerelease` runs `pnpm check && pnpm build && pnpm test:e2e`.

## Preserve

- `pnpm check` stays fast (~400 ms, no browser) and executes only the Vitest suite under `src/`.
- Zero changes to `src/` runtime or gameplay code.
- Zero external runtime assets or network requests in the built app.
- Strict TypeScript (`tsconfig.json`) and Biome (`biome.json`) rules remain intact.

## Constraints

- **Fast dev loop:** `pnpm check` remains headless Vitest-only (`< 2 s` on local machine); browser startup cost (~3–10 s) is isolated to `pnpm test:e2e` and `pnpm prerelease`.
- **Headless WebGL2:** Chromium runs with SwiftShader (`--use-gl=angle`, `--use-angle=swiftshader`, `--enable-unsafe-swiftshader`). Real Pointer Lock gameplay, Web Audio bass drop, and NF-01 (≥ 55 FPS on Iris Xe) remain outside Playwright's scope.

## Decisions

- **D-01** Add a minimal 3-test Playwright smoke suite (boot/WebGL2, no-WebGL2 fallback, Pointer Lock refusal) rather than skipping Playwright or automating Pointer Lock flight — catches real DOM/shader/build regressions before Phases 2–3 with ~50 lines of test code and zero `src/` edits; costs `@playwright/test` devDependency + ~200 MB Chromium binary. *(answered by engineer, 2026-12-16)*
- **D-02** Add `"test:e2e": "playwright test"` and wire it into `"prerelease": "pnpm check && pnpm build && pnpm test:e2e"` — keeps `pnpm check` instant while giving one full end-to-end prerelease gate against `dist/`. *(answered by engineer, 2026-12-16)*
- **D-03** Scope Vitest in `package.json` (`vitest run src --passWithNoTests`) so Vitest never picks up `e2e/*.spec.ts` — avoids adding a separate `vitest.config.ts`.
- **D-04** Serve `dist/` via `vite preview --port 4173 --strictPort` in `playwright.config.ts` with `reporter: 'list'` — tests the production bundle and avoids generating HTML report artifacts on normal runs.

## Behavioral home

`e2e/smoke.spec.ts` (new) — owns the browser smoke assertions and init-script stubs for no-WebGL2 and Pointer Lock refusal; does not own gameplay logic or rendering internals.

Other files touched:
- `playwright.config.ts` (new) — Chromium project with SwiftShader flags and `vite preview` webServer.
- `package.json` — add `@playwright/test` devDependency, `"test:e2e"`, update `"check"` (`vitest run src --passWithNoTests`) and `"prerelease"`.
- `.gitignore` & `biome.json` — ignore `test-results` / `playwright-report` so failure artifacts are never committed or linted.
- `README.md` — list `pnpm test:e2e` and `pnpm prerelease`.
- `docs/specs/matrix-sandbox.md` — record browser smoke coverage alongside existing test seams and known limits.

## Test seams

- `e2e/smoke.spec.ts` against `vite preview` (new) — catches broken `index.html` IDs, `WebGLRenderer`/Three.js boot crashes, shader compile errors, external asset leaks, no-WebGL2 fallback, and Pointer Lock refusal UI; misses visual fidelity, real Pointer Lock mouse look, audio playback, and NF-01 hardware FPS.
- `vitest run src` (existing) — catches pure gameplay, collision, city layout, FX, input, timescale, and loop invariants; misses real browser DOM/WebGL wiring.

## Steps

1. **Preflight & install.** Add `@playwright/test` as a devDependency (`pnpm add -D @playwright/test`) and install Chromium (`pnpm exec playwright install chromium`). Stop and report if Chromium download or OS system libraries are unavailable in this environment. — check: `pnpm exec playwright --version` succeeds.
2. **Config & ignore rules.** Add `playwright.config.ts` (Chromium + SwiftShader args, `webServer` running `pnpm exec vite preview --port 4173 --strictPort`, `reporter: 'list'`), update `.gitignore` (`test-results`, `playwright-report`) and `biome.json` (`!**/test-results`, `!**/playwright-report`), and update `package.json` (`check`, `test:e2e`, `prerelease`). — check: `pnpm check` passes.
3. **Smoke tests.** Write `e2e/smoke.spec.ts` with the three tests (WebGL2 boot + zero external requests, no-WebGL2 fallback, Pointer Lock refusal). — check: `pnpm build && pnpm test:e2e` passes all 3 tests.
4. **Distill & verify.** Update `docs/specs/matrix-sandbox.md` (Keep list below) and `README.md` (`Run` section), then run `pnpm prerelease`. — check: `pnpm prerelease` passes (output shown) and `docs/specs/matrix-sandbox.md` reflects the Keep list.

## Open questions

None.

## Durable doc target

`docs/specs/matrix-sandbox.md`

Keep:
- browser smoke coverage (`e2e/smoke.spec.ts` against `dist/` via `vite preview`: WebGL2 boot with zero console/page errors and zero external requests, no-WebGL2 fallback, Pointer Lock refusal message)
- separation of fast `pnpm check` (Vitest `src/` only) from `pnpm test:e2e` and `pnpm prerelease`
- updated Known limits (visual fidelity, real Pointer Lock gameplay, audio, and NF-01 hardware FPS remain manual)

Final step: distill these into `docs/specs/matrix-sandbox.md` before review; delete this plan once review passes.

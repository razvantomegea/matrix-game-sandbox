# Phase 1 review fixes

Baseline: working tree of 2026-12-16 on `main`, before its first commit (record the SHA here once it exists) · Level: L2 · Status: READY, awaiting acceptance

Fixes the findings of the 2026-12-16 review. Where this plan and [the Phase 1 plan](2026-12-16-matrix-phase1.md) differ, this one wins. Finding IDs appear in brackets so the follow-up review can trace them.

## Outcome

- Double-tapping Space on a surface in flight leaves the player standing there, without a jump. [P-01, S-01]
- The camera banks by the same amount at 30, 60 and 120 FPS. [P-02, S-02]
- Crossing `FLIGHT.boomSpeed` shows a cone around the line of flight, travelling with the player. [P-03, S-03]
- Flying into a wall stops motion into it and keeps sideways motion. Being pinned never fires `boom`. [P-04, S-04]
- `boom` cannot repeat until speed has dropped below 80 % of `boomSpeed`, even after leaving and relaunching flight. [S-06]
- Phase 3 starts from code without duplicated movement logic, silent failures or hidden casts. [T-01 to T-15]

## Preserve

- Controls, every C-01 tuning value, and the `Intent`, `World` and `PlayerState` shapes.
- Wall-run entry and wall-jump behavior, including wall contact in `air`.
- Swept roof landing: vertical landing is resolved before walls.
- The generated city: the same seed gives the same boxes, props and textures.
- At most 3 building meshes, at most 16 decals, at most 30 steps per frame.

## Constraints

- **NF-01:** Chrome stable, 1080p, Iris Xe class GPU, default config, 60 s of supersonic flight back and forth along the street at `z = 0` between the city edges → median ≥ 55 FPS over that window. If it fails, reduce `RAIN.count`, then `CITY.blocks*`. [P-05]

## Decisions

Answered by the engineer, 2026-12-16:
- **D-01** The boom cone travels with the player, aligned with the direction of flight. Cost: `boom` events gain a direction, and `fx.update` takes the eye position.
- **D-02** All findings are in scope, behavior first, then cleanup in separate steps. Cost: the largest diff.
- **D-03** Git is set up by the engineer, with `origin` as the remote. Each step below is its own commit. Pushing needs a request.

Proposed, confirmed by accepting this plan:
- **D-04** `doubleTap` consumes `jump` when it exits flight.
- **D-05** Bank eases toward the unclamped target, and the *result* is clamped to ±`maxBank`. Today the target is clamped first, which discards most of a frame's mouse movement because it all arrives in one step. This needs no contract change. Cost: a small ripple at 30 FPS.
- **D-06** Wall contact removes only the velocity component going into the wall, and only in `flying`. Doing the same in `air` would slow angled approaches and change when wall-runs start.
- **D-07** `GameEvent` becomes a union: `boom` carries `dir: Vector3` (unit velocity); `launch`, `impact` and `land` are unchanged.
- **D-08** `main.ts` caps frame time once at `LOOP.maxFrameSec` and uses it for focus, simulation and FX. FPS statistics use the uncapped time. [S-07]
- **D-09** Gameplay tuning moves to `config.ts` with unchanged values: bank gain, boom re-arm ratio, easing rates, minimum focus to activate, and shake amplitudes. Purely visual constants stay beside their use. [S-05, T-13]
- **D-10** A missing element or 2D context throws at startup. Cost: a browser that refuses a 2D context now fails visibly instead of showing blank textures. [T-01, T-06]

## Behavioral home

`src/player.ts` owns movement, transitions and event emission. It does not own collision geometry or rendering.

Other files touched:
- `fx.ts`: cone, shared dust geometry, typed timed effects
- `main.ts`: frame cap, eye position, element lookup, statistics
- `hud.ts`: exported `requireElement`, start-screen rain lifecycle
- `input.ts`, `timescale.ts`, `atmosphere.ts`, `config.ts`, `tsconfig.json`: small cleanups
- `city.ts`: keeps textures and meshes
- `city-layout.ts` (new): pure layout and `mulberry32`, testable without a canvas
- `canvas.ts` (new): canvas types, the one factory, and a 2D-context getter that throws
- `canvas.fake.ts` (new, tests only): the stub now duplicated in two test files

## Test seams

- `updatePlayer` with an in-memory `World` (existing): catches transitions, velocity, events and bank; misses how it looks.
- `createInput` feeding `updatePlayer` (existing functions, new combination): catches flags that only occur together, as in S-01; misses real browser events.
- `createFxSystem` with a real `Scene` (existing): catches cone axis and position, decal order and leaks; misses visibility on screen.
- `generateCityLayout` (new): catches footprints, determinism and a clear spawn; misses rendering.
- Manual browser run: catches visuals, audio, Pointer Lock and NF-01.

## Steps

Behavior steps start with a failing test. "Check" means `pnpm check` passes, plus what is listed.

1. **Baseline.** Run `pnpm check` and `pnpm build` on the untouched code and record the output. If either fails, stop and report. Check: output recorded.
2. **Flight exit** [S-01]. In `updatePlayer`, ignore `jump` after a double-tap exit. Check: on a roof in `flying`, two taps through `createInput` give `ground`, `vel.y = 0`, unchanged height and no event. The same exit in mid-air gives `air`.
3. **Bank** [S-02]. Apply D-05. Check: a 2 rad/s turn delivered every 1, 2 and 4 steps averages 0.30 ±0.02 rad over the last second. At 4 rad/s, peak roll is between 0.49 and 0.50.
4. **Wall contact and boom arming** [S-04, S-06]. In `updateFlying`, resolve walls before the boom check. Derive the contact normal from the horizontal correction and remove velocity going into it. Stop forcing `boomArmed = true` on launch. Check: Shift+W into a wall for 1 s gives no `boom` and speed into the wall below 0.01 m/s. A 45° hit keeps its sideways speed. Exit at 216 m/s, then relaunch: one `boom` in total.
5. **Boom cone** [S-03, T-09]. Apply D-07. In `main.ts`, compute the interpolated eye position before calling `fx.update(worldDt, realDt, eyePos)`. Keep the cone's direction from the moment of crossing. Rotate its +Y axis onto `dir` with `Quaternion.setFromUnitVectors`, grow its scale `s` from 2 to 8 over its life, and centre it at `eyePos + dir * (s + 2)`, so its open base stays 2 m ahead. Replace the `default` branch in `onEvent` with a `never` check. Check: for a horizontal and a diagonal `dir`, the cone axis is parallel to `dir` and its centre follows a moving `eyePos`. Manual: visible in forward flight.
6. **Frame and Pointer Lock handling** [S-07, S-08, S-10, P-05]. Apply D-08. Clear the start message when the lock is gained, and show the refusal message when `requestPointerLock()` rejects. Run the start-screen rain only while that screen is visible, including the no-WebGL2 case. Make the dev statistics a rolling 60 s median of unpaused frames, refreshed once per second and restarted on resume. Check, manual: a refused lock shows the message, and it is gone on the next normal pause; the rain stops during play and returns on Esc.
7. **Player cleanup, plus one behavior fix** [T-03, T-12, T-13]. Extract one landing helper, one wall-run integration helper, and one function each for ground, wall-run and air, so `updatePlayer` reads as look → flight toggle → one call per mode. Replace `easeToward` with `MathUtils.damp`. Apply D-09. Behavior fix: the wall-run entry step now checks for ground like every other step. Check: existing player tests pass unedited; a new test lands on the entry step.
8. **Startup failures** [T-01, T-02, T-05, T-06]. Export `requireElement(id, elementClass)` with an `instanceof` check and use it for every lookup. Add `canvas.ts` and `canvas.fake.ts`. Use `TIME.worldSlow` and `FLIGHT.superSpeed` in `main.ts`, and `MathUtils.lerp` for `lerpAngle`. Check: a factory returning a null context throws; `getElementById` appears only in `requireElement`.
9. **City split** [T-04, T-14]. Move layout to `generateCityLayout(rng)`, called before the textures with the same `rng` so the output is unchanged. Size the ground and its texture repeat per axis, and use the larger block count for the downtown falloff. Check: footprint, determinism and spawn tests run without a canvas; before the move, record the box count and the first and last box, and confirm they match afterward.
10. **FX and leftovers** [T-07, T-11, T-13]. Share one dust geometry. Store material, opacity and scale on each timed effect, which removes the casts and `userData.scale`. Remove `getDecalCount`, `userData.role`, the unused `Atmosphere` fields and the unused detach function. Name the repeated moon offset, rain slant and lamp height. Check: after 20 launches have expired, the scene holds no effect objects and every dust burst used the same geometry.
11. **Test quality and strictness** [T-08, T-10, T-15]. Add or correct:
    - Decals: the survivors of 20 dives are the last 16, by position.
    - Wall-run: still running at 1.5 s, ended by 1.65 s; also ends on Shift release and on losing the wall.
    - Gentle landing below `landSpeed` gives `ground` and `land`.
    - Building meshes are counted by their window `emissiveMap`, not a tag.
    - Remove `S1`, `S6`, `T1` and `§2` from test names.
    - Enable `noUnusedLocals` and `noUnusedParameters`.

    Check: temporarily breaking FIFO order and the 1.6 s limit each turns a test red.
12. **Distill** [S-05, S-09]. Update the spec with the Keep list below. Check: its tuning table matches `config.ts` line by line.
13. **Final verification.** Run `pnpm check` and `pnpm build`, then the manual checks and NF-01. Check: output and the measured median are reported. Anything not run is reported as not run.

## Open questions

None.

## Durable doc target

`docs/specs/matrix-sandbox.md`

Keep:
- the full tuning table, and the corrected statement that `config.ts` holds gameplay tuning
- flight exit, bank, wall contact and boom re-arm rules (D-04 to D-06)
- the `GameEvent` union with `dir` (D-07)
- the `wallrun→ground` transition
- the frame-time cap (D-08) and startup failure behavior (D-10)
- the NF-01 route and measurement window, with the measured result

Final step: distill these before review. Delete this plan and the Phase 1 plan once the follow-up review passes.

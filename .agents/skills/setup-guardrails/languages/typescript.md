# TypeScript pack

Verify every rule name and option against the installed linter and TypeScript versions before writing config.

## Config

- `tsconfig`: `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `noFallthroughCasesInSwitch`, `noUnusedLocals`, `noUnusedParameters` (or the linter equivalent). `verbatimModuleSyntax` where the module setup supports it. `exactOptionalPropertyTypes` is opt-in.
- Lint (`typescript-eslint`, `oxlint --type-aware`, hybrid `oxlint && eslint`, or `biome` — existing tools win):
  - `@typescript-eslint/no-explicit-any`.
  - `@typescript-eslint/no-floating-promises` — needs type-aware linting (`parserOptions.projectService` or `project`); confirm the installed version supports it.
  - `@typescript-eslint/ban-ts-comment` with `ts-expect-error: allow-with-description`, `ts-ignore: true`, `ts-nocheck: true`.
  - No `as unknown as` (`no-restricted-syntax` on a `TSAsExpression` whose expression is `as unknown`).
  - No `process.env` outside one validated env module (`no-restricted-properties` with an override for that file; validate with a Standard Schema validator like Zod/Valibot/ArkType or the repo's validator).
- Boundaries via the repo's tool (`fallow`, `dependency-cruiser`, `eslint-plugin-boundaries`, or Nx `@nx/enforce-module-boundaries` tags): cross-feature imports only through the feature's public `index.ts`; shared UI primitives cannot import the data layer; no import cycles.

## Forbidden silencing

`@ts-ignore`, `@ts-nocheck`, `eslint-disable` / `oxlint-disable` / `biome-ignore` without a reason, `.only(`, `.skip(`, `as unknown as`, `any` in new code.

## Check commands

Format check (`prettier --check` / `biome format`), `oxlint --type-aware` (or `oxlint && eslint` / `eslint .` / `biome lint`), `tsc --noEmit` (or `tsc -b`), fast unit tests, boundary/health check (`fallow` / `depcruise src` / Nx boundaries).

## Review rules (judgement)

- Validate all external data at boundaries (HTTP, storage, env, messages).
- `satisfies` over `as`; `unknown` in `catch`; exhaustive `switch` through a `never` check.

## Framework add-ons (only when detected)

- **Next.js:** `server-only` in DB/auth/DAL modules; mutations through one safe-action wrapper; no DB access from route files; `"use client"` only at leaf components.
- **NestJS:** thin controllers; a Standard Schema or repo validation pipe at the edge; one exception filter with one error shape; emit OpenAPI for separate frontends instead of sharing runtime DTO packages.
- **Any SQL:** no `SELECT *`; no N+1; indexes on foreign keys; transactions for multi-step writes.

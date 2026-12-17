# Cross-language boundaries pack

Applies to in-process FFI when TypeScript calls Rust or C++ (N-API, napi-rs, wasm-bindgen) or Python calls Rust or C++ (PyO3, pybind11, nanobind), and to network/service API contract seams (OpenAPI, Protobuf, JSON Schema).

## Rules

- **One boundary module per language pair.** Nothing else calls across.
- **Generated bindings are never hand-edited.** They are regenerated, or verified unchanged, inside the check command.
- **Convert and validate at the boundary**, with types on both sides; nothing untyped leaks into either language.
- **Ownership and lifetimes are documented** at the boundary: who frees memory; no borrowed pointer kept past the call.
- **No Rust panic and no C++ exception crosses the ABI.** Catch at the boundary and map to the host language's errors.
- **Threading is explicit:** release the GIL for long Python calls; never block the Node main thread (use async work or worker threads).
- **Pin toolchain and ABI versions** (N-API version, Python `abi3` / limited API).
- **Contract tests run from the calling language** at the boundary seam.

## Network / Service API Seams

- **Schema is the single source of truth** (OpenAPI, Protobuf, JSON Schema): emit from the owning service and generate typed clients instead of sharing runtime DTO packages across the network boundary.
- **Generated clients are never hand-edited** and are verified unchanged/compatible inside the check command.

## Forbidden silencing

Hand edits to generated binding files; `unsafe` at the boundary without `// SAFETY:`.

## Check commands

The binding generator in verify mode (or regenerate and `git diff --exit-code`), plus the caller-side contract tests.

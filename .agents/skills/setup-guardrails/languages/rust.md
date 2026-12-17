# Rust pack

Check that the pinned toolchain supports each lint and attribute.

## Config

- `rust-toolchain.toml` pins the toolchain.
- `#![forbid(unsafe_code)]` where possible; otherwise every `unsafe` block carries a `// SAFETY:` comment (clippy `undocumented_unsafe_blocks`).
- No `unwrap`/`expect` in library code (clippy `unwrap_used`, `expect_used`; allowed in tests).
- `#[expect(lint, reason = "...")]` instead of `#[allow]` (stable since Rust 1.81).
- `cargo deny` (licenses/advisories) and workspace crate-boundary rules when the repo uses them.

## Forbidden silencing

`#[allow(...)]` / `#![allow(...)]`, `#[ignore]` without `= "reason"`, `unsafe` without `// SAFETY:`.

## Check commands

`cargo fmt --check`, `cargo clippy --all-targets --all-features -- -D warnings`, `cargo test`.

## Review rules (judgement)

- Errors are typed at module boundaries; no panics for recoverable conditions.
- Lifetimes and ownership are visible in signatures, not hidden behind `clone()` sprawl.

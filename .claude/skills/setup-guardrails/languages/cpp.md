# C++ pack

Verify flags against the compilers and clang-tidy version in use.

## Config

- clang-format, and clang-tidy with `WarningsAsErrors`, driven by `compile_commands.json`.
- Warnings: `-Wall -Wextra -Wpedantic -Werror` (GCC/Clang) or `/W4 /WX` (MSVC).
- ASan/UBSan in debug test builds where the toolchain supports them.
- CMake presets (`CMakePresets.json`); tests through the existing framework via `ctest`.

## Forbidden silencing

`NOLINT` without a check name and reason (use `NOLINT(check-name)`), removing warning flags, `#pragma` warning disables without a reason.

## Check commands

`clang-format --dry-run --Werror`, `clang-tidy -p build`, `cmake --build --preset <dev>`, `ctest --preset <dev>`.

## Review rules (judgement)

- RAII only: no raw `new`/`delete` in new code; owning smart pointers or values.
- Ownership is clear in every signature (value, reference, `unique_ptr`, `span`).

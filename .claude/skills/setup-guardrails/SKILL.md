---
name: setup-guardrails
description: >-
  Use only when the user asks to set up guardrails in a product repo: one check
  command, git hooks, CI, lint packs and an agent guard hook. Read-only audit
  first, then applies what was approved.
metadata:
  author: Razvan Tomgea
  version: "1.0.0"
  tags: engineering, guardrails, ci, lint
---

# Setup Guardrails

Move every mechanical rule out of prose and into tooling. Runs in a **product repo**, never in `agentic-engineering` itself. Prose keeps judgement calls only (`review-change`). Routine chat follows [caveman](../caveman/SKILL.md) (full prose for approval prompts, risks, irreversible actions, security, and persisted files).

## Phase 1 — read-only audit, then STOP

Change no files. Detect and report:

1. **Languages, toolchains and versions** (lockfiles, `.nvmrc`/`.node-version`, `.python-version`, `rust-toolchain.toml`, `CMakePresets.json`, compilers).
2. **Existing tools:** formatters, linters, type checkers, test runners, boundary tools, git-hook managers (husky, lefthook, pre-commit), CI (`.github/workflows/`, `.gitlab-ci.yml`, others), secret scanners.
3. **Check-like commands** already present (`package.json` scripts, `justfile`, `Makefile`, `tox`/`nox`, `cargo` aliases).
4. **Gaps** against each relevant pack in [languages/](languages/): [typescript.md](languages/typescript.md), [python.md](languages/python.md), [rust.md](languages/rust.md), [cpp.md](languages/cpp.md), and [boundaries.md](languages/boundaries.md) when two languages call each other or across network/service API contract seams (e.g. OpenAPI, Protobuf, JSON Schema, including same-language TypeScript clients and services).
5. **Exact files** to create or modify, with a one-line purpose each.
6. **Baseline strategy** for legacy violations (below) and the **risks** (CI time, noisy legacy, Windows support).

End with: reply **APPROVE ALL**, **APPROVE <items>**, or **REVISE: <notes>**. Do not continue without it.

## Phase 2 — apply only what was approved

### Rules

- **Existing tools win.** ESLint stays ESLint (no switch to Biome); husky or pre-commit is extended (no lefthook added). Propose a new tool only to fill a gap.
- **One check entrypoint** in what the repo already uses (`package.json` script, `just`, `make`). For every language present it runs: format check, lint, typecheck, fast tests, architecture-boundary check. It must work on Windows (no bash-only syntax in npm scripts).
- **Legacy debt never blocks work.** Use each tool's native baseline or suppression file where one exists; otherwise apply strict settings to changed paths only. Record the strategy in `docs/guardrails.md`. Never mass-fix legacy code inside an unrelated change.
- Never loosen an existing strictness setting to make the new check pass.

### Git hooks

- **pre-commit:** format and lint the staged files.
- **pre-push:** the check command.

### CI

- **Quality gate:** the check command with a frozen lockfile (`npm ci`, `pnpm install --frozen-lockfile`, `uv sync --locked`, `cargo --locked`).
- **Tests and build.**
- **Secrets scan:** gitleaks, or semgrep `p/secrets`.
- **Semgrep for TS/Python:** `p/owasp-top-ten` plus custom rules for raw SQL string building, `dangerouslySetInnerHTML` / `bypassSecurityTrust*`, and `eval`/`exec`.

Verify each action, rule set and flag against its current docs before writing it.

### Agent guard (install last)

Copy [scripts/guard.mjs](scripts/guard.mjs) and [scripts/guard.config.json](scripts/guard.config.json) to the product repo's `scripts/`. Node only, so it runs on Windows, macOS and Linux without jq or bash. Tune patterns in the config (migration commands, deletable dirs, protected paths), not in the script.

It blocks: `git push`, any `--force`, `reset --hard` (including a unique prefix such as `--h`), `clean -f` and its `--force` prefixes (`--f`, `--forc`), `branch -D`, whole-tree `checkout`/`restore` (`.`, `:/`, `*`, `*?`, `**/*`, `:(glob)**/*`, `:(top)`, quoted, or collapsed like `src/../.`, a parent path that resolves to the work tree such as `git -C src checkout ..`, or paths from `--pathspec-from-file`, `$(...)` or backticks), `checkout-index -a` or `--stdin` with `-f`, `checkout -f` and its `--force` prefixes without a file path, `switch -f` and `switch --discard-changes`, a one-shot `git -c alias.<name>=...` that expands to one of these, `--no-verify`; recursive force deletes outside build/temp dirs (including `git rm --forc -r`, GNU prefixes such as `rm --r --f`, `rm -r` of an existing directory without `-f`, `sudo` with flags, util-linux wrappers such as `flock`/`ionice`/`script -c`, and PowerShell `Remove-Item -r -Force`); `git submodule update`/`deinit -f`; `git worktree remove -f`; `xargs` feeding `rm` or a discarding `git` command from input it cannot read; publish commands; configured migration commands; printing env files; reading `.env*` (except `.env.example`), `*.pem`, `*.key`, private SSH keys; edits to guard, hook, CI and baseline files; new suppressions without a reason. Backslash-newline continuations are joined before those checks. ANSI-C `$'...'`, `$(...)`, backticks, and `<()`/`>()` are checked the same way; `$(...)` and backticks count inside double quotes too. An unquoted backslash is the character it escapes (`gi\t checkout .`, `r\m -rf src`, `git clean \-fd`, `c\at .env`); drive paths, `.\` / `..\`, and `dist\sub` stay Windows paths. Subshells, brace groups, shell keywords, redirections, `trap` actions, here-strings and here-documents do not hide a command. `cd` / `pushd` / `Set-Location` move the directory used for later commands. Literal `echo`/`printf` output is checked when a shell runs it; other generated scripts (`curl … | bash`, `eval "$(tool init)"`) are blocked. Every message names the rule and says: fix the root cause, or ask the human.

**Claude Code** — `.claude/settings.json` (PreToolUse; exit 2 blocks and stderr reaches the agent):

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash|Read|Edit|Write",
        "hooks": [{ "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR\"/scripts/guard.mjs" }]
      }
    ]
  }
}
```

Merge into an existing settings file; never replace other entries. Wire the hook **last**, because from then on the guard protects its own files and the hook config.

**Other agents** (Cursor, Codex, Gemini CLI): git hooks and CI are their enforcement layer. Their hook APIs have different tool names and payloads; wire one only after verifying its current docs and adding guard tests for that payload.

### Verify

Run the new check command and show its output; feed the guard one blocked and one allowed payload and show the exit codes (2 and 0).

## Examples

- **Use:** "Set up guardrails for this repo."
- **Do not use:** fixing a lint error inside a feature → `implement-change`.

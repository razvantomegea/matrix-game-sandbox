# Python pack

Verify rule codes and options against the installed tool versions.

## Config

- ruff for lint and format, configured in `pyproject.toml` (`[tool.ruff]`).
- `mypy --strict` or pyright `strict` on new and changed modules (per-module overrides for legacy; record them in `docs/guardrails.md`).
- pytest.
- Pin the interpreter in `.python-version`; use uv only if the repo already does.
- Boundaries (multi-module repos): enforce import directionality with `import-linter` or the repo's architecture-test tool.

## Forbidden silencing

- `Any` in new public signatures (ruff `ANN401`).
- `# type: ignore` without `[code]` (ruff `PGH003`).
- Bare `# noqa` (ruff `PGH004`).
- Bare `except:` (ruff `E722`).
- `@pytest.mark.skip` without `reason=`.

## Check commands

`ruff format --check`, `ruff check`, `mypy` (or `pyright`), `pytest -q` on the fast suite.

## Review rules (judgement)

- Parse external data at the boundary into typed models (pydantic, dataclasses, attrs: whatever the repo uses).
- Catch the narrowest exception that the code can actually handle.

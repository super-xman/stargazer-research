# Repository Instructions

Canonical source: [`AGENTS.md`](../AGENTS.md). If any instruction here conflicts with `AGENTS.md`, follow `AGENTS.md`.

## Key Pointers

- Rules, directory boundaries, validation matrix, changelog/README boundaries, and merge blockers live in `AGENTS.md`.
- Multi-agent documentation sync: every code/UI/API/config/strategy/workflow change must update `docs/CHANGELOG.md` (and affected `docs/*.md` or subproject `README.md`) in the same turn so collaborating agents share up-to-date context, reconciling any superseded `[Unreleased]` entries.
- Claude compatibility entry: `CLAUDE.md` -> `AGENTS.md`; `.claude/skills/` contains copies of the repository skills for checkouts that cannot create symlinks.
- Repository collaboration skills live in `.agents/skills/` (`analyze-pr`, `analyze-issue`, `fix-issue`); keep them aligned with `AGENTS.md`.
- Path-specific guidance lives in `.github/instructions/*.instructions.md`.
- Local review artifacts default to chat output (optional local archive in `.reviews/`, gitignored).
- After changing AI governance assets, run `python scripts/check_ai_assets.py`.

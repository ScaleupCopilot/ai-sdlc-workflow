# ai-sdlc-workflow

Claude Code agents that work on GitHub issues and pull requests (explore, implement, review, verify, triage, update-branch, feature-map), plus the shell tools their workflows use.

- `agents/` contains one folder per agent, each with its script and prompts. `agents/shared/` holds the code they share and its unit tests.
- `agent-tools/` contains `gh-retry.sh`, a `gh` wrapper that retries transient failures; `agent-status.sh`, which writes each run's status comment; and their tests.
- `docs/SETUP.md` explains how the agent workflows, the GitHub App and the token handling are set up.

This code was moved from `roughley/startup-sourcing` (`.sandcastle/agents-workflow/` and `.github/agent-tools/`) with its git history.

## Development

Needs Node 22+, plus bash and `jq` 1.6+ for the agent-tools tests.

```sh
npm ci
npm run typecheck   # tsc over agents/
npm test            # agents/shared/*.test.ts, then agent-tools/test-agent-tools.sh
```

CI runs the type-check and both test suites on every push to `main` and on every pull request.

## Versions

Consumers pin a release tag such as `v1.0.0`.

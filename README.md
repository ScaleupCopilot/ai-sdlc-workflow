# ai-sdlc-workflow

Claude Code agents that work on GitHub issues and pull requests (explore, implement, review, verify, triage, update-branch, feature-map), plus the shell tools their workflows use.

- `agents/` contains one folder per agent, each with its script and prompts. `agents/shared/` holds the code they share and its unit tests.
- `agent-tools/` contains `gh-retry.sh`, a `gh` wrapper that retries transient failures; `agent-status.sh`, which writes each run's status comment; and their tests.
- `docs/SETUP.md` explains how the agent workflows, the GitHub App and the token handling are set up.
- A repo using the agents can keep a `.agents/` folder (`CODING_STANDARDS.md`, and `config.yaml` for the setup command, model, plugins and brain). `docs/SETUP.md` ("Per-repo settings") describes it.
- `docs/ai-sdlc-migration/` holds the tickets for moving the agents into this repo and making them reusable by other projects.

This code and the tickets were moved from `roughley/startup-sourcing` (`.sandcastle/agents-workflow/`, `.github/agent-tools/` and `docs/ai-sdlc-migration/`) with their git history.

## Development

Needs Node 22+, plus bash and `jq` 1.6+ for the agent-tools tests.

```sh
npm ci
npm run typecheck   # tsc over agents/
npm test            # every agents/**/*.test.ts, then agent-tools/test-agent-tools.sh
```

CI runs the type-check and both test suites on every push to `main`, on every `v*` tag, and on every pull request. Runs on `main` and on tags are never cancelled, so every commit a consumer pins has a finished run.

## Versions

Consumers pin a release tag such as `v1.0.0`.

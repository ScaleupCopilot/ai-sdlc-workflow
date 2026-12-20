# ai-sdlc-workflow

Claude Code agents that work on GitHub issues and pull requests (plan, implement, bug-fix, review, verify, implement-pr, triage, update-branch, feature-map), as reusable GitHub workflows any repo can call, plus the shell tools those workflows use.

- `agents/` contains one folder per agent, each with its script and prompts. `agents/shared/` holds the code they share and its unit tests.
- `.github/workflows/<agent>.yaml` are the reusable workflows (`on: workflow_call`). `.github/workflows/agent-*.yaml` are this repo's own wrappers that call them, and the starting point for a consumer's.
- `agent-tools/` contains the scripts the workflows run: installing the agent code and the plugins under `/opt`, the `gh` retry wrapper, the status comment, the handoff between jobs, the checked push, and their tests.
- `bin/` and `setup/` are the `setup` command a consumer runs with `npx 'github:ScaleupCopilot/ai-sdlc-workflow#v1' setup`: the shim templates, the label list and the code that writes them. `docs/CONSUMER-SETUP.md` is its user guide.
- `skills/` holds the `build-ticket` and `build-feature-map` skills that triage and feature-map use, vendored from `ScaleupCopilot/sdlc-skills`, and `find-docs`, Upstash's Context7 docs-lookup skill vendored from `upstash/context7` (MIT, pinned). The workflows install them, with the brain skills, as the `agent-skills` plugin.
- `docs/SETUP.md` explains how to adopt the workflows, how a run is split into jobs, and how the GitHub App and tokens are set up. `docs/RELEASING.md` covers releases and the `v1` tag; `docs/VERIFY-WORKFLOWS.md` is the post-merge checklist.
- A repo using the agents can keep a `.agents/` folder (`CODING_STANDARDS.md`, and `config.yaml` for the setup command, harness, model, plugins and brain). `docs/SETUP.md` ("Per-repo settings") describes it. Each agent installs the required plugins its prompts use; `plugins:` adds extras for every agent, each written `<owner>/<repo>:<plugin>[@<ref>]` ("Plugins" in `docs/SETUP.md`).
- `docs/ai-sdlc-migration/` holds the tickets for moving the agents into this repo and making them reusable by other projects.

This code and the tickets were moved from `roughley/startup-sourcing` (`.sandcastle/agents-workflow/`, `.github/agent-tools/` and `docs/ai-sdlc-migration/`) with their git history.

## Development

Needs Node 22+, plus bash and `jq` 1.6+ for the agent-tools tests.

```sh
npm ci
npm run typecheck   # tsc over agents/, setup/ and bin/
npm test            # every agents/**/*.test.ts and setup/**/*.test.ts, then every agent-tools/test-*.sh
```

CI runs the type-check, both test suites and actionlint on every push to `main`, on every `v*` tag, and on every pull request. Runs on `main` and on tags are never cancelled, so every commit a consumer pins has a finished run.

### Agent-tools tests

`agent-tools/test-*.sh` cover all nine production scripts against stub `gh` binaries and real git repos — no network. `npm run test:agent-tools` runs them all; each is also runnable on its own with `bash agent-tools/<name>.sh` (needs bash and `jq` 1.6+).

| Test script | Covers | Fixtures |
|---|---|---|
| `test-agent-tools.sh` | `gh-retry.sh`, `agent-status.sh` | stub `gh` binaries |
| `test-check-agent-secret.sh` | `check-agent-secret.sh` | none (environment variables only) |
| `test-handoff.sh` | `handoff.sh`, `push-bundle.sh` | real git repos + a local bare `origin` |
| `test-install-central.sh` | `install-central.sh` | a fake central checkout + a stub `npm` |
| `test-install-plugins.sh` | `install-plugins.sh` | a staged plugins tree |
| `test-publish-tools.sh` | `finish-run.sh`, `post-thread-replies.sh` | a stub `gh` |

What each production script does is documented in `docs/SETUP.md` ("Shared tools and retries").

## Versions

Consumers call the workflows at a major tag such as `@v1`, which moves to each `v1.x.y` release, or at a commit SHA with a version comment that Dependabot can bump. See `docs/RELEASING.md`.

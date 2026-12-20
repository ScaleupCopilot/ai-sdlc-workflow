# Plan — Issue #31: Setup CLI and docs for the harness choice

## TL;DR

`setup` writes `.agents/config.yaml` and checks GitHub secrets, but both are hardwired to Claude.
This issue makes the harness a setup-time choice: a `--harness` flag (and an interactive prompt),
the right secret checked and offered, the opencode config keys written on a first run, and the
choice documented in README/CONSUMER-SETUP alongside the already-complete SETUP.md.

The harness model already exists in `agents/shared/`; the work threads one new value (`harness`)
through the five `setup/*.mjs` files and resolves it **before** file-planning and the readiness
check.

## Scope decision (resolved in the issue thread)

@roughley asked that the CLI also change the harness on an **existing** setup, and chose: *"a
plain `--harness` on an existing config now rewrite harness + model."* This overturns the original
AC 3 (existing config immutable, `--harness` ignored). This plan implements @roughley's decision:

- **No config yet:** `--harness` if passed; else an interactive prompt (default `claude`); else
  `claude`. A first opencode run writes active `harness`/`model` keys.
- **Config exists, `--harness` passed and different:** rewrite the `harness:` and `model:` keys in
  place (opencode → placeholder `provider/model`; claude → the default Claude model), leaving every
  other byte alone. Same harness passed → no rewrite.

## Design decisions

1. **Resolve the harness once, early, in `cli.mjs::main`** — after `readSelection` (which reports
   the configured harness, `claude` by default, or `null` when no config exists) and the ref check,
   but before `planFiles`, `checkReadiness`, and any prompt. Interactive prompt gated by
   `isTTY && !noInput && !dryRun` (the existing ask gate plus dry-run).

2. **`--harness` validation in `parseOptions`** — accept only `claude`/`opencode`; any other value
   throws a `SetupError` listing the allowed values. The literal list lives in `.mjs`
   (`HARNESS_NAMES`), cross-checked against `agents-config.ts` in `files.test.ts` (same pattern as
   the agent names).

3. **Config writing on create** (`configStarter`): for `claude`, all keys commented as today, plus
   a new commented `# harness: claude`. For `opencode`, write **active** `harness: opencode` and an
   active placeholder `model: provider/model` (valid per `isProviderModel`, so the file parses, but
   obviously fake — the summary tells the user to replace it).

4. **Config rewrite on an existing config** (`rewriteHarness`): a focused scalar-key line editor
   that replaces an active `key:` value, uncomments a `# key:` default line, or appends the key.
   Runs only when `--harness` is passed on an existing config and differs from the configured one.

5. **Readiness** (`checkReadiness(gh, repo, harness)`): checks the secret the harness needs —
   `CLAUDE_CODE_OAUTH_TOKEN` for claude, `OPENCODE_API_KEY` for opencode. `AGENT_APP_PRIVATE_KEY`
   unchanged. `Readiness.secrets` becomes dynamic on the agent-secret name.

6. **Prompting for the missing secret** (`askForMissing`): asks for the harness's secret, driven by
   the readiness map (the non-`AGENT_APP_PRIVATE_KEY` key), with per-secret prompt wording. New
   `askHarness(ask)` helper for the interactive harness choice.

## Files to touch

| File | Change |
|---|---|
| `setup/agents-dir.mjs` | `HARNESS_NAMES`/`DEFAULTS.harness`; `configStarter` takes `harness`; `starterModel`; `readConfiguredHarness`; `rewriteHarness` |
| `setup/files.mjs` | `readSelection` reports the configured harness; `planFiles`/`planConfig` thread `harness` (create) and the switch (existing) |
| `setup/github.mjs` | `checkReadiness(gh, repo, harness)` checks the harness's secret; `Readiness` typedef |
| `setup/ask.mjs` | `askForMissing` asks for the harness's secret from the readiness map; `askHarness` prompt |
| `setup/cli.mjs` | `--harness` + validation; resolve harness early; prompt; thread into plan/readiness; summary note; USAGE |
| `setup/*.test.ts` | the matching coverage |
| `README.md` | config-key list: add `harness` |
| `docs/CONSUMER-SETUP.md` | harness choice, `--harness` option, harness-dependent secret |
| `docs/SETUP.md` | small note: the `setup` command's harness prompt/flag (key reference already complete) |

## Test scenarios

- Opencode first run writes active `harness`/`model` placeholder; checks/offers `OPENCODE_API_KEY`.
- Claude first run byte-identical to today's starter plus the commented `# harness:` line.
- Re-run with `--harness opencode` on a claude config rewrites `harness`/`model`.
- Re-run with the same harness leaves the config alone.
- Non-interactive, no `--harness` → `claude`, no prompt.
- `--harness bogus` exits non-zero, lists `claude, opencode`.
- `--dry-run --harness opencode` writes nothing, shows what would change.
- `readConfiguredHarness`: absent → `claude`; bad value → error.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

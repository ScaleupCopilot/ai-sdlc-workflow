# Setup CLI and docs for the harness choice

2026-12-16

| Field | Value |
| --- | --- |
| Status | Ready |
| Change name | `setup` asks for the harness and checks that harness's secrets; docs cover opencode |
| Related features | Consumer setup command (#7) |
| Complexity | Low — one prompt, one secret check, doc updates |
| Blast radius | Low — runs on demand in one repo |
| Links | Conversation, 2026-12-16 (`opencode-harness-source.md`); depends on `harness-setting-and-agent-factory` and `opencode-workflow-runtime` |

## 1. The change

**Today** — `setup` writes a `config.yaml` with a Claude model and plugin defaults, and only checks for and asks for `CLAUDE_CODE_OAUTH_TOKEN` (`setup/ask.mjs`, `setup/github.mjs`).

**Proposed** — `setup` asks which harness to use (default Claude), writes `harness` and a matching `model` to `config.yaml`, and checks for and offers to set the secret that harness needs. README, `docs/CONSUMER-SETUP.md` and `docs/SETUP.md` explain how to choose and configure opencode.

**Why** — Consumers can't adopt opencode without hand-editing config and guessing secret names.

## 2. Acceptance criteria

- [ ] Given a new repo and the user picks opencode, when `setup` runs, then `config.yaml` has `harness: opencode` and a placeholder `model` in `provider/model` form, and the summary tells the user to set the model.
- [ ] Given `harness: opencode`, then the readiness report checks the opencode provider secret (`OPENCODE_API_KEY`) instead of `CLAUDE_CODE_OAUTH_TOKEN`, and offers to set it with hidden input.
- [ ] Given an existing `config.yaml`, when `setup` runs again, then `harness` and `model` are left unchanged, `--harness` is ignored, and the readiness report follows the `harness` already in the file.
- [ ] Given a non-interactive run, then the harness defaults to Claude unless `--harness opencode` is passed.
- [ ] Given `--harness` with any value other than `claude` or `opencode`, then `setup` exits with an error listing the allowed values.
- [ ] Given the docs, then a reader can configure opencode end to end, including which secret to set and which config keys to add.
- [ ] Existing `setup` behaviour for Claude still works; `setup` tests pass.

## Open questions

- [ ] **Agent:** Flag name? — default: `--harness claude|opencode`.
- [ ] **Agent:** Which secret and extra config keys does setup handle for opencode? — default: `OPENCODE_API_KEY` and `harness` + `model` only, as in `harness-setting-and-agent-factory`; revisit if its custom-provider question adds config keys.
- [ ] **Agent:** What non-interactive means for the harness default? — default: `--no-input` or no TTY.

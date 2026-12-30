# Setup CLI and docs for the harness choice

2026-12-16

| Field | Value |
| --- | --- |
| Status | Shipped in [#60](https://github.com/ScaleupCopilot/ai-sdlc-workflow/pull/60) (released in `v2.1.0`) |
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

- [x] Given a new repo and the user picks opencode, when `setup` runs, then `config.yaml` has `harness: opencode` and a placeholder `model` in `provider/model` form, and the summary tells the user to set the model.
- [x] Given `harness: opencode`, then the readiness report checks the opencode provider secret (`OPENCODE_API_KEY`) instead of `CLAUDE_CODE_OAUTH_TOKEN`, and offers to set it with hidden input.
- [x] Given an existing `config.yaml`, when `setup` runs again, then `harness` and `model` are left unchanged, `--harness` is ignored, and the readiness report follows the `harness` already in the file. *(Changed on the issue owner's call: without `--harness`, or with the harness already set, the config is left alone. A different `--harness` switches it, rewriting only the `harness` and `model` keys, and warns if an active `provider:` is left behind after switching away from opencode.)*
- [x] Given a non-interactive run, then the harness defaults to Claude unless `--harness opencode` is passed.
- [x] Given `--harness` with any value other than `claude` or `opencode`, then `setup` exits with an error listing the allowed values.
- [x] Given the docs, then a reader can configure opencode end to end, including which secret to set and which config keys to add.
- [x] Existing `setup` behaviour for Claude still works; `setup` tests pass.

## Open questions

- [x] **Agent:** Flag name? — default: `--harness claude|opencode`. — **Resolved:** `--harness claude|opencode`
- [x] **Agent:** Which secret and extra config keys does setup handle for opencode? — default: `OPENCODE_API_KEY` and `harness` + `model` only, as in `harness-setting-and-agent-factory`; revisit if its custom-provider question adds config keys. — **Resolved:** `OPENCODE_API_KEY`, `harness` and `model` only; `provider:` stays a hand edit documented in `docs/SETUP.md`
- [x] **Agent:** What non-interactive means for the harness default? — default: `--no-input` or no TTY. — **Resolved:** `--no-input`, `--dry-run` or no TTY

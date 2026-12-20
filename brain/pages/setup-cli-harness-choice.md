---
id: setup-cli-harness-choice
title: "setup CLI chooses the harness; --harness on an existing config rewrites harness+model"
category: decision
status: active
tags: [setup, harness, cli, opencode]
created: "2026-12-20T17:40:36"
updated: "2026-12-20T17:36:28"
---

<!-- compiled_truth -->
## Decision
`setup` chooses the harness before it plans files or checks secrets, because the harness decides which `config.yaml` keys are written and which agent secret is checked and offered.

- **First run (no `.agents/config.yaml`):** `--harness claude|opencode` if given; otherwise an interactive prompt (default claude) when setup can ask; otherwise `claude`. Setup can ask only with a TTY and without `--no-input` or `--dry-run`.
- **opencode starter:** `harness: opencode` and `model: provider/model` are written as active keys. The model is a placeholder that fails at config time, so "Next steps" tells the user to replace it. The claude starter stays commented out as before, plus a commented `# harness: claude`.
- **Re-run on an existing config:** without `--harness`, or with the harness already configured, the file is left alone and the readiness report follows the configured harness. A *different* `--harness` switches: `rewriteHarness()` (`setup/agents-dir.mjs`) rewrites only the `harness` and `model` keys (claude → the default model, opencode → the placeholder) and keeps every other byte.
- **Switching away from opencode** leaves any active `provider:` block behind (it is opencode-only and would fail the parse), so setup warns to remove it by hand rather than editing it.
- **Secrets:** the readiness check and the hidden-input offer cover `CLAUDE_CODE_OAUTH_TOKEN` on claude and `OPENCODE_API_KEY` on opencode, never both. Setup doesn't write `provider:`; a custom provider stays a hand edit documented in `docs/SETUP.md`.
- An unknown `--harness` value exits listing `claude, opencode`.

## Why
- The planning doc said `--harness` should be ignored on an existing config. The issue owner chose to have it switch instead, so changing harness doesn't mean hand-editing the config. Switching rewrites only two keys so a repo's other edits survive.
- No interactive prompt in CI or on a dry run: the default stays claude, the harness that needs no extra keys.

Related: [[harness-setting-and-agent-factory]], [[consumer-setup-command]].


## Timeline

- time: 2026-12-20T17:40:36
  kind: decision
  summary: "setup CLI chooses the harness; --harness on an existing config rewrites harness+model"
  source: "issue #31"
  affects: [setup-cli-harness-choice]

- time: 2026-12-20T17:36:28
  kind: decision
  summary: "Filled the empty template with the shipped #31 behaviour"
  source: "PR #60"
  affects: [setup-cli-harness-choice]

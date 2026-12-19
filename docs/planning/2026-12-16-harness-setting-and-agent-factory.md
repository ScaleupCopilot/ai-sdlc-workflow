# Harness setting and agent factory

2026-12-16

| Field | Value |
| --- | --- |
| Status | Needs input — 1 user question |
| Change name | `harness` setting in `.agents/config.yaml` and one agent factory that honours it |
| Related features | Consumer `.agents/` config (#5); `consumer-agents-config` decision |
| Complexity | Low — one config key, one factory, ten call sites |
| Blast radius | Medium — every agent run goes through the factory; a wrong default breaks all consumers |
| Links | Conversation, 2026-12-16 (`opencode-harness-source.md`); first of the opencode harness tickets |

## 1. The change

**Today** — Every agent calls `claudeAgent()` (`agents/shared/common.ts`), which always builds Claude Code with `CLAUDE_CODE_OAUTH_TOKEN`. `.agents/config.yaml` has no way to choose a harness.

**Proposed** — `.agents/config.yaml` accepts `harness: claude | opencode`, defaulting to `claude`. A single `agent()` factory builds Claude Code or opencode from that setting, with each harness's own credentials, and all nine agents (ten call sites) use it. The resolved harness is exposed as a `prepare` job output for later workflow steps.

**Why** — Consumer repos can't run the agents on any model or provider other than Claude.

**Out of scope** — Structured output on opencode (`structured-output-without-resume`), workflow install and secrets (`opencode-workflow-runtime`), and the setup CLI (`setup-cli-harness-choice`).

## 2. Acceptance criteria

- [x] Given no `harness` key, when an agent runs, then it uses Claude Code exactly as today.
- [x] Given `harness: opencode` and a `model` in `provider/model` form, when an agent runs, then it is built with `sandcastle.opencode(model, …)` and the provider credential from the environment.
- [x] Given `harness: opencode` with a bare model name such as `claude-opus-4-8`, or no `model` key in the file (the Claude default model does not count), when the config is resolved, then it fails with an error naming `model` and the expected `provider/model` form.
- [x] Given `harness: codex` or any other value, when the config is resolved, then it fails with an error listing the allowed values.
- [x] Given a resolved config, then the `prepare` job outputs `harness` alongside `plugins`, `brain` and `setup` in every reusable workflow.
- [x] No agent file still calls `claudeAgent()`; the existing config and agent tests still pass.

## Open questions

- [x] **User:** How does a consumer supply opencode's provider? Options: (a) only providers opencode knows by name, with a `provider/model` value and a key secret; (b) also a custom OpenAI-compatible provider (name, base URL, key env var) in `.agents/config.yaml`, as LSI-Demo needs for Ollama Cloud. — **Resolved:** (b): optional `provider:` (`name`, `base_url`) for a custom OpenAI-compatible endpoint, alongside named providers
- [x] **Agent:** Which env var carries the opencode credential? — default: one secret, `OPENCODE_API_KEY`, mapped to the provider's expected variable by the factory. — **Resolved:** one secret, `OPENCODE_API_KEY`, wired as the provider key via `{env:OPENCODE_API_KEY}` in the root-owned opencode config
- [x] **Agent:** Should `model` have an opencode default? — default: no; require it when `harness: opencode`. — **Resolved:** no default; `model` required in `provider/model` form

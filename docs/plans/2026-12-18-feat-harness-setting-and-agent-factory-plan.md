# Plan — Harness setting and agent factory (issue #27)

## Summary & difficulty

**Low complexity, medium blast radius.** One new config key (`harness`), one factory
function (`agent()`) replacing `claudeAgent()`, 10 call-site renames, one new `prepare`
output in 9 reusable workflows, plus config/resolver tests. The only non-mechanical parts
are (a) the harness-aware `model` validation (opencode requires an *explicit* `provider/model`
model key — the defaulted Claude model does not count) and (b) the `provider/model` form check.
Every agent run funnels through the one factory, so the real risk is a wrong default silently
changing behaviour for all consumers — guarded by "`harness` absent ⇒ Claude exactly as today".

## Decisions

1. **`harness` key.** `.agents/config.yaml` accepts `harness: claude | opencode`, default
   `claude`. Added to `AgentsSettings`, `defaultSettings()`, the parser `KEYS` allow-list, and
   `checkResolved()`. Any other value fails with an error listing the allowed values.

2. **`model` has no opencode default; require `provider/model` form.** `defaultSettings().model`
   stays `claude-opus-4-8`, but that default is only valid for `harness: claude`. When
   `harness: opencode`, the parser requires the `model` **key to be present in the file** (the
   defaulted Claude model does not satisfy it) and to match `provider/model` form (non-empty
   provider, a `/`, non-empty model). A bare name or a missing key fails naming `model`.
   Validation lives in `parse-agents-config.ts` (the only layer that sees whether the key was
   present vs defaulted); `checkResolved()` re-asserts the invariant defensively on the resolved
   JSON via a shared `isProviderModel` helper.

3. **The factory `agent()`** replaces `claudeAgent()` in `common.ts`:
   - `harness: claude` → `sandcastle.claudeCode(model, { env: { CLAUDE_CODE_OAUTH_TOKEN } })` —
     byte-for-byte today's behaviour.
   - `harness: opencode` → `sandcastle.opencode(model, { env: { OPENCODE_API_KEY } })`.
   - `claudeAgent` is deleted; all 10 call sites import and call `agent()` instead.

4. **opencode credential: a single `OPENCODE_API_KEY`, read by the factory.** The full
   provider→variable mapping table and the workflow secret plumbing are finalized with
   `opencode-workflow-runtime` (install + secrets, out of scope here). This ticket's factory
   just establishes the env-reading contract; it does not pass the secret into the agent step.

5. **`harness` becomes a `prepare` output in all 9 reusable workflows.** `resolve-config.ts`
   adds `harness: settings.harness` to `formatGithubOutput(...)` and to the CLI summary log;
   each reusable workflow adds `harness: ${{ steps.config.outputs.harness }}` to
   `prepare.outputs`. No *consumer* of that output is added here (that is
   `opencode-workflow-runtime`). An unused job output is harmless.

6. **Custom-provider block (option b) is designed-for but delivered later.** `sandcastle.opencode`
   has no `baseURL` parameter, so a custom OpenAI-compatible provider/base-URL only takes effect
   once opencode's root-owned config file is written (that is `opencode-workflow-runtime`'s job).
   This ticket ships the `harness`/`model`/factory mechanics; the `provider` schema + base-URL
   wiring land with the runtime ticket.

## Files touched

- `agents/shared/agents-config.ts` — `harness` in `AgentsSettings`/`defaultSettings()`;
  `HARNESS_NAMES`, `isHarness`, `isProviderModel`; validate in `checkResolved()`.
- `agents/shared/parse-agents-config.ts` — `harness` in `KEYS`; validate value; enforce the
  opencode `model` present-and-`provider/model` rule; return `harness`.
- `agents/shared/common.ts` — replace `claudeAgent()` with `agent()` (branch on `harness`).
- `agents/shared/resolve-config.ts` — `harness` in `formatGithubOutput(...)` and CLI summary.
- 9 agent entry files — rename import + call `claudeAgent()` → `agent()` (10 sites).
- 9 reusable workflows — add `harness:` to `prepare.outputs`.
- `agents/shared/agents-config.test.ts` + `resolve-config.test.ts` — new cases.
- `docs/SETUP.md` — document `harness` in the "Per-repo settings" table.

## Acceptance-criteria mapping

| AC | Covered by |
|---|---|
| no `harness` ⇒ Claude as today | Decisions 1, 3; default + factory test |
| `opencode` + `provider/model` ⇒ `sandcastle.opencode(model,…)` + env credential | Decisions 3, 4 |
| `opencode` + bare/absent model ⇒ error naming `model` + form | Decision 2; parser tests |
| `codex`/other ⇒ error listing allowed values | Decision 1; parser test |
| `prepare` outputs `harness` in every reusable workflow | Decision 5 |
| no `claudeAgent()` left; existing tests pass | Decision 3 |

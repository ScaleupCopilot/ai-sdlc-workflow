# Agent plugins are never installed, so prompts run without their skills

| Field | Value |
| --- | --- |
| Status | Ready |
| Create date | 2026-12-19 |
| Bug name | Plugin skills (ce-plan, ce-work, ce-code-review, pr, ponytail-review) are unavailable in every agent run |
| Severity | High — every agent silently skips the skill its prompt is built around and improvises instead |
| Affected area | Plugin install step in all 9 agent workflows; brain tools install step; agent prompts; `agents/shared/opencode-config.ts` |
| Blast radius | High — every agent run on every consumer repo, on both harnesses |
| Links | [#45](https://github.com/ScaleupCopilot/ai-sdlc-workflow/issues/45), [Plan run 50517528056](https://github.com/ScaleupCopilot/ai-sdlc-workflow/actions/runs/50517528056/job/155875474931), [plan.yaml](../../.github/workflows/plan.yaml), [common.ts](../../agents/shared/common.ts), [opencode-config.ts](../../agents/shared/opencode-config.ts) (on `main`), [brain: prompts-name-skills-not-slash](../../brain/pages/prompts-name-skills-not-slash.md) |

## 1. The defect

**Steps to reproduce**

1. Add `agent:plan` to an issue (any repo using the default plugins).
2. Watch the "Install Claude Code and plugins" step: each plugin reports "enabled from marketplace".
3. Read the agent output.

**Expected**: the agent loads `compound-engineering:ce-plan` with the Skill tool, as its prompt tells it to.

**Actual**: "The ce-plan skill's plugin didn't load in this session." The agent plans without it, and its comment says "no ce-plan skill available in this run".

**Environment**: all agent workflows; Claude Code 2.1.348, `claude-plugins@0.2.0`.

**Frequency**: Always.

**Out of scope**: the `--setting-sources user,project,local` flag in `agent()`, which works and stays.

## 2. Acceptance criteria

- [ ] Given the default plugin list, when any agent workflow installs plugins, then `claude plugin list` on the runner shows each one as installed and enabled. Today it shows only the built-ins. *(Mechanism changed: plugins now load with `--plugin-dir` from `/opt/agent-plugins`, which `claude plugin list` doesn't show. Confirmed locally; the check on the runner waits for the first dogfood run.)*
- [x] Given a plugin fails to install or doesn't show up, when the install step runs, then the job fails before the agent starts and names the missing plugin.
- [x] Given `brain: true`, when the brain tools install, then the brain skills are in `~/.claude/skills` without an interactive prompt. Today `./setup` waits on `[y/N]` and gets no answer. *(met by the generated `agent-skills` plugin; `./setup` no longer runs)*
- [x] Given `harness: opencode`, when the opencode config is written, then its `skills.paths` point at the plugins' new install location.
- [x] Given any agent prompt, when it is read, then it names the skills its task should use and tells the agent to stop and report if one is unavailable, rather than improvise. *(met by the code-appended "Required skills" block; verify, update-branch and triage-dedupe need none)*
- [x] Given any workflow that installs plugins with `claude-plugins`, when the workflow tests run, then they fail.
- [x] Given a `plugins:` entry in the new harness-neutral format (marketplace repo plus plugin name), when either harness (`claude` or `opencode`) runs, then it gets that plugin's skills from the same entry. Given an old `claude-plugins` registry ID (`@owner/marketplace/plugin`), when the config is parsed, then it fails with an error that shows the new format. `DEFAULT_PLUGINS`, this repo's `.agents/config.yaml`, `setup/templates` and `docs/SETUP.md` use the new format. The release notes flag it as a breaking change.

## 3. Open questions

- [x] **Agent:** Exact syntax of a `plugins:` entry. Default: `<owner>/<repo>:<plugin>`, e.g. `EveryInc/compound-engineering-plugin:compound-engineering`. Read the marketplace name from the repo's `.claude-plugin/marketplace.json` after `marketplace add`; don't make consumers type it. — **Resolved:** `<owner>/<repo>:<plugin>[@<ref>]`; the installer reads `.claude-plugin/marketplace.json` itself.
- [x] **Agent:** Which skills do the prompts that name none (`verify`, `update-branch`, `triage/dedupe`) use, and does every prompt use `brain-page`? — default: no skill for those three, since none fits; name `brain-page` only in plan, implement, implement-pr, bug-fix and review, and only when `brain: true`. — **Resolved:** no skill for those three; brain runs get a `brain` CLI note rather than `brain-page`.
- [x] **Agent:** compound-engineering's install warns that it needs `bun` for its packages. Install bun on the runner? Default: yes, if any skill the prompts use calls it; otherwise skip it and note why. — **Resolved:** skipped; the skills the prompts use don't need bun (to confirm in the first dogfood run).
- [x] **Agent:** Root cause and install mechanism. Default: replace `claude-plugins`, which (reproduced locally) only clones the marketplace and sets `enabledPlugins`. It never writes `~/.claude/plugins/installed_plugins.json` or `plugins/cache/`, so Claude Code ignores the plugin. Use `claude plugin marketplace add <repo>` then `claude plugin install <plugin>@<marketplace> --scope user`, both `< /dev/null`. Doing that in a clean HOME made the plugin and its ce-* skills load. — **Resolved:** replaced `claude-plugins` with our own fetch into root-owned `/opt/agent-plugins`, loaded with `--plugin-dir` (claude) and `skills.paths` (opencode).

# Pass large prompt context as files

2026-12-16

| Field | Value |
| --- | --- |
| Status | Shipped in [#58](https://github.com/ScaleupCopilot/ai-sdlc-workflow/pull/58) (released in `v2.1.0`); the opencode criteria wait for a live run |
| Change name | Diffs, PR comments and issue bodies go to files the prompt points to |
| Related features | Per-repo prompt overrides (#6); `harness-setting-and-agent-factory` |
| Complexity | Medium — eight prompts (review, verify, implement-pr, triage-format, triage-dedupe, implement, bug-fix, explore) and their override placeholders change together |
| Blast radius | Medium — consumer prompt overrides that use the old placeholders must keep working |
| Links | Conversation, 2026-12-16 (`opencode-harness-source.md`); reference: LSI-Demo passes `DIFF_PATH` and `PR_COMMENTS_PATH` |

## 1. The change

**Today** — review, verify and implement-pr put the whole diff in the prompt (`{{DIFF_TO_MAIN}}`); review and implement-pr put in `{{PR_COMMENTS_JSON}}`; triage (format and dedupe prompts) puts in `{{ISSUE_BODY}}`; implement, bug-fix and explore put in `{{ISSUE_CONTEXT}}`. sandcastle passes an opencode prompt as one command-line argument, which Linux caps at 128 KiB.

**Proposed** — These values are written to files in the output dir, and the prompts reference the file paths, so prompt size no longer grows with the PR or issue.

**Why** — A large PR or issue would make an opencode run fail before the agent starts.

**Out of scope** — Changing what context each agent receives.

## 2. Acceptance criteria

- [ ] Given a PR whose diff is over 200 KiB, when review, verify or implement-pr runs on opencode, then the run starts and the agent reads the diff from the file. *(Built; needs the opencode "Large PR" run in `docs/VERIFY-WORKFLOWS.md`.)*
- [ ] Given an issue body or issue context over 200 KiB, when triage, implement, bug-fix or explore runs on opencode, then the run starts and the agent reads the content from the file. *(Built; needs a live opencode run.)*
- [x] Given a consumer prompt override that uses the old placeholders, then it still resolves, or fails with an error naming the replacement placeholder. *(Resolves with a warning naming the replacement; `prompts.test.ts`.)*
- [ ] Given `harness: claude`, then all eight prompts produce the same kind of output as today, including a triage dedupe run that sees the reformatted body. *(Prompt and argument tests pass; needs a live run of each agent.)*

## Open questions

- [x] **Agent:** New placeholder names — default: `DIFF_PATH`, `PR_COMMENTS_PATH`, `ISSUE_BODY_PATH`, `ISSUE_CONTEXT_PATH`, matching LSI-Demo's `DIFF_PATH`. — **Resolved:** the defaults
- [x] **Agent:** Keep the old placeholders working for consumer overrides? — default: yes; each keeps working for one release and its `required` check accepts the old or new name. — **Resolved:** yes, for one release, with a warning; each alias works only in its own prompt
- [x] **Agent:** Apply to both harnesses or opencode only? — default: both, so prompts don't fork by harness. — **Resolved:** both

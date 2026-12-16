---
id: triage-author-permission-gate
title: "Triage runs only for issue authors with write access, checked by API permission lookup, never author_association"
category: decision
status: active
tags: [triage, security, workflows]
created: "2026-12-15T18:53:43"
updated: "2026-12-15T18:53:49"
---

<!-- compiled_truth -->
Triage starts on every `issues: opened/edited` event, so on a public repo anyone can feed text to an agent. The guard lives in `triage.yaml`'s gate job (not the consumer's copied wrapper): it calls `GET /repos/{repo}/collaborators/{author}/permission` with the job's read-only `github.token` and proceeds only on `admin` or `write` (the legacy field reports maintain as write, the triage role as read). Any lookup failure skips the issue.

Never gate on `author_association`. GitHub fills it in webhook payloads from *public* org membership only, so a private org member appears as CONTRIBUTOR or NONE. The original wrapper `if:` did exactly that and silently skipped every triage run in this repo (all 8 runs up to 2026-12-15, including the maintainer's own issues). Adding CONTRIBUTOR is not a fix: it admits anyone with a merged commit.

The workflow invariant test enforces both rules: an author-gated called workflow must run the permission lookup in its first job, and no called workflow may mention `author_association`.


## Timeline

- time: 2026-12-15T18:53:43
  kind: decision
  summary: "Created this page: Triage runs only for issue authors with write access, checked by API permission lookup, never author_association"
  source: "fix/triage-permission-check, 2026-12-15"
  affects: [triage-author-permission-gate]

- time: 2026-12-15T18:53:49
  kind: decision
  summary: Initial decision
  source: "fix/triage-permission-check, 2026-12-15"
  affects: [triage-author-permission-gate]

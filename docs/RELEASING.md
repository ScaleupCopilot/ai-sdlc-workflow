# Releasing

Consumers call the agent workflows at `@v1` or `@v1.1`, or at a commit SHA with a version comment.
Every run uses the agent code from the exact commit its pin resolves to, so a release is a tag.
The `setup` command (`docs/CONSUMER-SETUP.md`) writes `@v<major>` or `@v<major>.<minor>` from the
`version` in `package.json`, so the version and both floating tags must move together.

## Before the first release

These protect every consumer, so they must exist before the repo is public:

1. **Ruleset on `main`:** require a pull request with one approval, require the `CI` check, and
   block force pushes and deletion.
2. **Ruleset on tags `v*`:** only repository admins can create, move or delete them.
3. **No bypass for the App.** The `ai-sdlc-workflow` App must not be on either ruleset's bypass
   list. The agents run here too (dogfooding), and a stolen publish token must not be able to
   change `main` or move `v1`.
4. **Then make the repo public** (Settings → General → Danger zone → Change visibility). GitHub
   only lets another account call a reusable workflow from a public repo, or from a private one
   with the same owner.

## Cutting a release

1. In the release PR, set `version` in `package.json` (and `package-lock.json`, with
   `npm install --package-lock-only`) to the version you are about to tag. Merge it to `main` and
   wait for CI to pass on the merge commit.
2. Tag it with the same version. CI fails on a `vX.Y.Z` tag that doesn't match `package.json`. A change a consumer must act on, such as a new required input
   or secret, a renamed workflow, or wider wrapper permissions, is a new major (`v2.0.0`), and
   `v1` stays where it is.

   ```sh
   git fetch origin
   git tag -a v1.2.0 -m "v1.2.0" origin/main
   git push origin v1.2.0
   ```

3. Move the major and minor tags to the release, so `@v1` and `@v1.2` consumers pick it up on
   their next run. The first release of a new major or minor creates the tag instead:

   ```sh
   git tag -fa v1 -m "v1 -> v1.2.0" v1.2.0
   git tag -fa v1.2 -m "v1.2 -> v1.2.0" v1.2.0
   git push --force origin v1 v1.2
   ```

   Until `v1` exists, `npx 'github:ScaleupCopilot/ai-sdlc-workflow#v1' setup` can't run, and setup
   stops because the ref it would pin doesn't exist.

4. Write the release notes on GitHub from the tag, listing anything consumers should know
   (new agents, changed status messages, new optional settings). A major release says what a
   consumer must change, with the exact lines. Notes drafted ahead of a release are kept under
   "Release notes drafts" below; paste them in and delete them from this file once published.

Consumers pinned by SHA get a Dependabot PR for the new version (see `docs/SETUP.md`,
"Pinning a version").

## After a release that changes the workflows

Run the checklist in `docs/VERIFY-WORKFLOWS.md` for the agents the change touches.

## Release notes drafts

### v2.0.0

**Breaking: `plugins:` in `.agents/config.yaml` has a new format.** Run
`npx 'github:ScaleupCopilot/ai-sdlc-workflow#v2' setup`: it moves your shims to `@v2` and
migrates the former default `plugins:` entries: it deletes the three required plugins' lines
and rewrites the `context7` line. A list of only the four former defaults loses the key, so you
get v2's pinned defaults; a list of only the required three becomes `plugins: []`.
Fix any entry it
warns about, such as another old `@` ID or a one-line `plugins: [ ... ]` list, then commit the
shims and the config together. Until the config uses the new form, every v2 run fails in its
prepare step, and the status comment names the entry. A config with no `plugins:` key needs no
change. Step by step: `docs/CONSUMER-SETUP.md`, "Moving to v2".

An entry is now `<owner>/<repo>:<plugin>[@<ref>]`: a public GitHub marketplace repo, the
plugin's name in it, and an optional branch, tag or commit SHA. The old
`@owner/marketplace/plugin` IDs are rejected. For the former defaults (setup applies this for
you; the table is for hand edits):

| Old line | Replace with |
|---|---|
| `- "@EveryInc/every-marketplace/compound-engineering"` | `- EveryInc/compound-engineering-plugin:compound-engineering` |
| `- "@mattpocock/mattpocock/mattpocock-skills"` | `- mattpocock/skills:mattpocock-skills` |
| `- "@MoxyWolfLLC/moxywolf-plugins/ponytail"` | `- MoxyWolfLLC/moxywolf-plugins:ponytail` |
| `- "@anthropics/claude-plugins-official/context7"` | Delete it, or `- anthropics/claude-plugins-official:context7` to keep the MCP server |

`compound-engineering`, `mattpocock-skills` and `ponytail` are now always installed, at commits
this release pins, so you can delete their lines instead; a line without a ref replaces the
pinned version with the repo's default branch. `plugins:` lists only extras, and there are none by default: without the key, as with
`plugins: []`, you get the required plugins only.

**Context7 is a skill now.** The `context7` MCP plugin is no longer a default. Every agent gets
the `find-docs` skill instead, Upstash's Context7 skill vendored at a pinned commit, which runs
a pinned `ctx7` CLI and works on claude and opencode. List the MCP plugin under `plugins:` to
keep it as well (claude only).

**The plugins and skills now load.** In v1 the plugin install never made the plugins available
to Claude Code, and the brain skills never installed, so agents ran without the skills their
prompts name. Now:

- A new "Install plugins and skills" step fetches each plugin from its public repo, before any
  consumer code runs, into a root-owned, read-only `/opt/agent-plugins`. Its step summary lists
  each plugin's repo, ref and commit. A plugin that can't be fetched fails the run there, before
  the `setup` command, naming the plugin. Private marketplace repos aren't supported.
- The brain skills and the vendored `build-ticket`, `build-feature-map` and `find-docs` skills
  install as a plugin named `agent-skills`. The name is reserved in `plugins:`.
- A new "Check required skills" step fails the run, before the `setup` command, when an agent's
  required skill isn't installed. It is skipped for an agent whose `prompt.md` your repo
  replaces; an `append.md` doesn't skip it. The table is in `docs/SETUP.md`, "Plugins".
- If a required skill still fails to load, the agent stops, the run fails, and nothing is
  posted. Previously the agent carried on without it.
- On `opencode`, plugins give their skills only. MCP servers, hooks and commands load only on
  `claude`, so the `context7` MCP plugin, if listed, has no effect on opencode.

**Settings PR code could write are no longer loaded.** Claude Code runs with
`--setting-sources project,local`. Before the agent runs, the job deletes
`~/.claude/settings.json`, `~/.claude/skills`, `~/.claude/plugins`, `~/.agents/skills` and the
repo's `.agents/skills`, as well as the files it already removed. If your `setup` command put
skills or settings there for the agent, publish them as a plugin and add it to `plugins:`.

**Workflow steps.** "Install Claude Code and plugins" is now "Install Claude Code". The new
steps "Install plugins and skills" and "Check required skills" run before "Drop sudo".

**Staying on v1.** v1 keeps the old `plugins:` format and doesn't get the install fix. The
v1.x patch released alongside this one makes the v1 prompts stop and fail the run when a skill
they name doesn't load, instead of posting output made without it.

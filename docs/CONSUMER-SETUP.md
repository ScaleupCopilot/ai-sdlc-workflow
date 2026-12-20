# Setting up a repo with the `setup` command

The `setup` command gets a repo ready to run the shared agents. Run it from inside the repo. It:

- writes one wrapper workflow ("shim") per agent to `.github/workflows/`;
- creates `.agents/` with starter files;
- creates every label the agents use;
- checks the GitHub App, the variable and the secrets the agents need, and can set the missing ones.

Run it again after a release to bring the shims up to date. It keeps your own edits.

For what the agents do and how a run works, see [SETUP.md](SETUP.md).

## Before you start

- Node 22 or later.
- The GitHub CLI, logged in with `gh auth login`, with admin access to the repo. You need admin
  access to read and set Actions secrets.
- The `ai-sdlc-workflow` GitHub App created and installed on the repo. See
  [SETUP.md, "One-time setup"](SETUP.md#one-time-setup).

## Run it

From the repo's root folder (or any folder inside it):

```sh
npx 'github:ScaleupCopilot/ai-sdlc-workflow#v1' setup
```

`#v1` runs the latest `v1` release of the command. Always run setup from a release tag. A run
from `main` can write shims that call workflow features which are not released yet.

Keep the quotes. Without them, zsh can read `#` as a pattern and stop with
`zsh: no matches found` before npx runs.

To see what it would change without changing anything:

```sh
npx 'github:ScaleupCopilot/ai-sdlc-workflow#v1' setup --dry-run
```

npx can reuse a copy it fetched before. If a run doesn't seem to pick up a new release, clear
npx's cache (`npx clear-npx-cache`, or delete `~/.npm/_npx`) and run it again.

## Options

| Option | What it does |
|---|---|
| `--dry-run` | Changes nothing: no files, no labels, no secrets, no questions. The summary says what would change. |
| `--pin major` | The default. Shims call `@v1`, so they pick up every `v1.x.y` release. |
| `--pin minor` | Shims call `@v1.1`, so they pick up only `v1.1.x` releases. |
| `--ref <ref>` | Shims call this tag, branch or commit SHA instead. It overrides `--pin`. |
| `--agents a,b` | Install only these agents. Use it only on the first run, before `.agents/config.yaml` exists. After that, edit `agents:` in that file. |
| `--harness claude\|opencode` | The agent harness. Default `claude`. On a first run (before `.agents/config.yaml` exists) it writes the harness into that file; without it, a terminal run asks. On a repo already set up, passing it switches the harness, rewriting the `harness` and `model` keys. See ["Choosing the harness"](#choosing-the-harness). |
| `--repo owner/name` | Set up this GitHub repo. Needed when the checkout's remotes point at more than one repo (a fork with an `upstream` remote) and no `gh repo set-default` is set. |
| `--no-input` | Don't ask for missing secrets; only report them. |
| `--skills-only` | Only copy the vendored skills into `.claude/skills/` and stop. See ["Install the skills on their own"](#install-the-skills-on-their-own). |
| `--help` | Show the options. |

The agent names are `plan`, `implement`, `bug-fix`, `implement-pr`, `review`, `verify`,
`update-branch`, `feature-map` and `triage`.

## Choosing the harness

The agents run on one of two harnesses: `claude` (Claude Code, the default) or `opencode`. The
harness decides which API secret the workflows need and how the agents run. See
[SETUP.md, "Running on opencode"](SETUP.md#running-on-opencode).

- **A first run** (before `.agents/config.yaml` exists) resolves the harness from `--harness`, or,
  in a terminal, by asking (default `claude`); without a terminal and without the flag it is
  `claude`. For `opencode` it writes an active `harness: opencode` and a **placeholder**
  `model: provider/model` into the config. opencode has no default model, so replace that
  placeholder with a real `provider/model` (for example `anthropic/claude-opus-4-8`) before an
  agent runs — the summary reminds you.
- **A later run** with `--harness` switches the harness on the existing config, rewriting the
  `harness` and `model` keys (switching to `opencode` writes the placeholder model again). Without
  the flag, the configured harness is kept. Edit `.agents/config.yaml` by hand for any other change.

The secret setup checks and offers depends on the harness: `CLAUDE_CODE_OAUTH_TOKEN` for `claude`,
`OPENCODE_API_KEY` for `opencode`.

## Install the skills on their own

This repo vendors a few Claude Code skills (in its `skills/` directory) that the agents use on the
CI runner. To use them in your own interactive Claude Code sessions in a repo, install them into that
repo on their own — without running (or re-running) the full setup:

```sh
npx 'github:ScaleupCopilot/ai-sdlc-workflow#v1' setup --skills-only
```

This copies every vendored skill into `.claude/skills/<skill>/`, where Claude Code discovers
project-scoped skills. It does nothing else: no shims, no `.agents/`, no labels, and no GitHub calls,
so it needs neither the App nor a `gh` login and works offline. Re-running refreshes the installed
skills to the version you ran — if you edited a file under `.claude/skills/`, the refresh overwrites
it, since these are vendored upstream copies. Add `--dry-run` to see what it would copy without
writing anything. Commit the `.claude/skills/` files if you want them shared with everyone on the
repo.

Committing them doesn't change what the agents run: the agents install their own pinned copies of
these skills and skip the repo's. Any *other* skill you commit under `.claude/skills/`,
`.agents/skills/` or `.opencode/skills/` does reach the agents once it is on the default branch.
See [SETUP.md, "Repository skills"](SETUP.md#repository-skills).

## What it changes

**Shims.** It writes `.github/workflows/agent-<agent>.yaml` for each agent you chose. Each one
starts with a line like this:

```yaml
# ai-sdlc-workflow-shim: review sha256:3f1c…
```

The line marks the file as written by setup and holds a hash of the rest of the file. Leave it
in place.

**`.agents/`.** It creates these files only when they don't exist, and never changes them after
(except a v1 `plugins:` list in `.agents/config.yaml`; see [Moving to v2](#moving-to-v2)):

- `.agents/CODING_STANDARDS.md`: headings for your project's coding standards. Fill it in, or
  delete it. While it exists, the agents are told to follow it.
- `.agents/config.yaml`: every setting, commented out, with its default. See
  [SETUP.md, "Per-repo settings"](SETUP.md#per-repo-settings-agents).
- `.agents/prompts/README.md` and `.agents/prompts/<id>/README.md`: how to change an agent's
  instructions with `append.md` or `prompt.md`. See
  [SETUP.md, "Prompt overrides"](SETUP.md#prompt-overrides-agentsprompts).

**Labels.** It creates every label the agents read or write, with a set colour and
description. It doesn't change a label that already exists.

**Variable and secrets.** It reports whether the App is installed on the repo, and whether
these exist on the repo. It never prints their values.

| Name | Kind |
|---|---|
| `AGENT_APP_CLIENT_ID` | variable |
| `AGENT_APP_PRIVATE_KEY` | secret |
| `CLAUDE_CODE_OAUTH_TOKEN` or `OPENCODE_API_KEY` | secret |

The last secret depends on the harness: `CLAUDE_CODE_OAUTH_TOKEN` for `claude`, `OPENCODE_API_KEY`
for `opencode` (see ["Choosing the harness"](#choosing-the-harness)).

When one is missing and you run setup in a terminal, it asks for the value. Press Enter to skip
it. For `AGENT_APP_PRIVATE_KEY`, give the path to the App's `.pem` file. For the API key, what you
type isn't shown.

A check your `gh` login can't make is reported as **unknown**, not missing. The App check is
usually unknown for a repo owned by a personal account, and for an App installed on selected
repositories only: GitHub doesn't let a user's token see those. Setup only checks secrets and
variables set on the repo itself. A value your organisation provides shows as missing, so skip
it when asked.

## The summary

Setup ends with a summary of every file, label and check. Each line has one of these statuses:

| Status | Meaning |
|---|---|
| created | Didn't exist; setup added it. |
| updated | Setup changed it, for example to a new version. |
| removed | A shim for an agent no longer in `agents:`. |
| unchanged | Already as setup would write it. |
| skipped | Setup left it alone. The line says why. |
| failed | Setup tried and GitHub refused. The line gives the reason. |

Setup exits with code 1 when anything failed, and 0 otherwise. If input closes at a question
(Ctrl-D or Ctrl-C), setup stops asking, marks the rest "skipped (input closed)", and still
prints the summary.

## Running it again

Run setup again after a release, or after changing `agents:`.

- **A shim you haven't edited** is rewritten in full from the current release.
- **A shim you have edited** keeps your edits. Setup changes only the version in its `uses:`
  line, and reports "edited locally; only the ref changed". If your edit was a mistake, delete
  the file and run setup again to get a fresh copy.
- **A wrapper you copied by hand** (no marker line) is treated like an edited shim.
- **A shim pinned to a commit SHA** keeps its pin, and reports "pinned to a commit; pass
  --ref to change it". Pass `--ref` to move it.
- **`.agents/` files and labels** are never changed, except that setup moves a v1 `plugins:`
  list in `.agents/config.yaml` to the v2 form (see [Moving to v2](#moving-to-v2)), and `--harness`
  switches the harness (see [Choosing the harness](#choosing-the-harness)).

A major release (`v2`) may need changes a version bump can't make, such as a new input. The
release notes say what to do. For an edited shim, make that change by hand, or delete the file
and run setup again.

## Moving to v2

v2.0.0 changes how `plugins:` in `.agents/config.yaml` names a plugin. A repo with no `plugins:`
key needs no change: run setup with `#v2` to move the shims, and merge.

If your config has a `plugins:` list, a v2 run fails in its prepare step until it uses the new
form. Running setup at `#v2` makes that change for the former defaults (see the steps below).
For any other old entry, the status comment names it.

**The new form** is `<owner>/<repo>:<plugin>[@<ref>]`: the public GitHub repo that holds the
marketplace (`.claude-plugin/marketplace.json`), the plugin's name in it, and an optional
branch, tag or commit SHA. See [SETUP.md, "Plugins"](SETUP.md#plugins).

**The required plugins are always installed.** `compound-engineering`, `mattpocock-skills` and
`ponytail` are installed for the agents that use them whatever `plugins:` says, so `plugins:`
now lists only extras. The
former defaults map like this. Setup applies this table for you (see the steps below); it is
here for hand edits:

| Old line | New line |
|---|---|
| `- "@EveryInc/every-marketplace/compound-engineering"` | Delete it (always installed), or `- EveryInc/compound-engineering-plugin:compound-engineering` |
| `- "@mattpocock/mattpocock/mattpocock-skills"` | Delete it (always installed), or `- mattpocock/skills:mattpocock-skills` |
| `- "@MoxyWolfLLC/moxywolf-plugins/ponytail"` | Delete it (always installed), or `- MoxyWolfLLC/moxywolf-plugins:ponytail` |
| `- "@anthropics/claude-plugins-official/context7"` | Delete it (Context7 is built in as the `find-docs` skill), or `- anthropics/claude-plugins-official:context7` to keep the MCP server too |

A new line for a required plugin, with no ref, replaces this repo's pinned version with the
plugin repo's default branch. Deleting the line keeps the pinned version, so that is usually
the better choice. If your list held only former defaults, delete the whole `plugins:` key: v2's
defaults are the required plugins, and Context7 lookups come from the built-in `find-docs` skill
on both harnesses.

For any other plugin, find the GitHub repo that holds its marketplace. The old ID named the
marketplace, which is not always the repo's name (`every-marketplace` lives in
`EveryInc/compound-engineering-plugin`). The repo must be public, because the agent job fetches
it with no token.

**On opencode** only a plugin's skills load. Its MCP servers, hooks and commands load only with
`harness: claude`, so the `context7` MCP plugin has no effect there. The built-in `find-docs`
skill works on both.

The steps, from the repo's root folder:

1. Run setup at the new major:

   ```sh
   npx 'github:ScaleupCopilot/ai-sdlc-workflow#v2' setup
   ```

   It moves the shims to `@v2` (an edited shim keeps your edits and gets only the new `uses:`
   ref), and migrates the former default `plugins:` entries in `.agents/config.yaml`, reported
   as "updated (migrated N `plugins:` entries to v2)". It deletes the three required plugins'
   lines and rewrites the `context7` line, and leaves every other line, comment and key as it
   was. Then:

   - If the list held only the four former defaults, it removes the `plugins:` key and its
     lines, so you get the defaults: the required plugins at the versions this release pins,
     with Context7 lookups from the built-in `find-docs` skill instead of the MCP plugin.
   - If the list held other plugins too, it keeps them and the rewritten `context7` line. That
     line has no ref, so it follows the plugin repo's default branch. Delete it if the built-in
     `find-docs` skill is enough, or add `@<ref>` to pin it.
   - If the list held only the required plugins, it writes `plugins: []`: the required plugins,
     the same as v2's defaults.

   Add `--dry-run` first to see what it would change.
2. Fix any entry setup warns about. It leaves other `@` IDs alone, and a list it can't edit line
   by line (such as `plugins: [ ... ]` on one line); rewrite those by hand using the table and
   notes above.
3. Commit both changes together and merge them into the default branch. A v2 shim with an old
   `plugins:` list fails, and v1 doesn't read the new form, so neither change works alone.

A repo that stays on `@v1` keeps the old form. The latest v1 patch makes an agent stop and fail
the run, rather than carry on, when a skill its prompt names doesn't load.

## Moving from `explore` to `plan`

The `explore` agent is now called `plan`. Its label is `agent:plan`, its shim is
`agent-plan.yaml`, and its prompt id is `plan`. It does the same work as before. Setup doesn't
clean up after the old name, so a repo set up before the rename needs these steps by hand.

Do them as soon as the release with the rename is out. A shim on `@v1` picks it up straight
away, and until the steps are done:

- `agent-explore.yaml` calls `explore.yaml`, which no longer exists, so its runs fail.
- If `agents:` in `.agents/config.yaml` lists `explore`, every agent fails at startup, and
  setup refuses to run.

The steps, from the repo's root folder:

1. Rename the label, so issues that carry it keep it:

   ```sh
   gh label edit agent:explore --name agent:plan --description "Agent: plan this issue and write a spec"
   ```

   Adding `agent:plan` to an issue does nothing until step 6 is merged.

2. Delete the old shim:

   ```sh
   git rm .github/workflows/agent-explore.yaml
   ```

3. In `.agents/config.yaml`, replace `explore` with `plan`. Do it in the `agents:` list if
   there is one. In the commented-out list setup writes by default (`#   - explore`) it only
   tidies the file.
4. Delete `.agents/prompts/explore/`. Setup created it with a `README.md` that names
   `explore`, and step 5 writes a new one for `plan`. If the folder also has `append.md` or
   `prompt.md`, move those first, or they stop being read:

   ```sh
   mkdir -p .agents/prompts/plan
   git mv .agents/prompts/explore/append.md .agents/prompts/plan/   # only if it exists
   git mv .agents/prompts/explore/prompt.md .agents/prompts/plan/   # only if it exists
   git rm -r .agents/prompts/explore
   ```

5. Run setup to write `agent-plan.yaml` and `.agents/prompts/plan/README.md`:

   ```sh
   npx 'github:ScaleupCopilot/ai-sdlc-workflow#v1' setup
   ```

6. Commit and merge into the default branch. Then check that nothing still uses the old name:

   ```sh
   git grep -n explore -- .github .agents
   gh label list --search explore
   ```

## Choosing agents

`agents:` in `.agents/config.yaml` lists the agents the repo uses. Without it, setup installs
all of them.

```yaml
agents: [plan, implement, bug-fix, implement-pr, review, verify, update-branch, triage]
```

To add an agent, add its name and run setup. To remove one, delete its name and run setup.
Setup removes the shim if you haven't edited it. Otherwise it tells you to delete the file
yourself. It doesn't remove labels or `.agents/prompts/` folders.

The `implement` agent runs on issues without the `bug` label, and `bug-fix` on issues with
it. Both start from `agent:implement`, so keep both unless you never want one of them.
`implement-pr` starts from `agent:implement` on a pull request.

## Choosing a version

- `@v1` (the default) follows every `v1` release. `@v1.1` follows only `v1.1.x` fixes.
- For an exact pin, pass a commit SHA with `--ref`, and let Dependabot update it. See
  [SETUP.md, "Pinning a version"](SETUP.md#pinning-a-version). A later run of setup without
  `--ref` keeps the pin; run it with `--ref <new-sha>` to move it.

## Next steps

1. Review the changes, commit them, and merge them into the default branch. The agents read
   `.agents/` from the default branch only, and the shims run only once they are on it.
2. Install the App and add any variable or secret the summary still lists as missing or
   unknown. See [SETUP.md, "One-time setup"](SETUP.md#one-time-setup).
3. In a public repo, allow `pull_request_target` for the PR shims. See step 5 of
   [SETUP.md, "One-time setup"](SETUP.md#one-time-setup).
4. Try an agent: add `agent:plan` to an issue.

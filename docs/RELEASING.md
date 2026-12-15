# Releasing

Consumers call the agent workflows at `@v1`, or at a commit SHA with a version comment. Every
run uses the agent code from the exact commit its pin resolves to, so a release is just a tag.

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

1. Merge the changes to `main` and wait for CI to pass on the merge commit.
2. Tag it with the next version. A change a consumer must act on, such as a new required input
   or secret, a renamed workflow, or wider wrapper permissions, is a new major (`v2.0.0`), and
   `v1` stays where it is.

   ```sh
   git fetch origin
   git tag -a v1.2.0 -m "v1.2.0" origin/main
   git push origin v1.2.0
   ```

3. Move the major tag to the release, so `@v1` consumers pick it up on their next run:

   ```sh
   git tag -fa v1 -m "v1 -> v1.2.0" v1.2.0
   git push --force origin v1
   ```

4. Write the release notes on GitHub from the tag, listing anything consumers should know
   (new agents, changed status messages, new optional settings).

Consumers pinned by SHA get a Dependabot PR for the new version (see `docs/SETUP.md`,
"Pinning a version").

## After a release that changes the workflows

Run the checklist in `docs/VERIFY-WORKFLOWS.md` for the agents the change touches.

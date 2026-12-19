import * as sandcastle from "@ai-hero/sandcastle";
import { noSandbox } from "@ai-hero/sandcastle/sandboxes/no-sandbox";
import { agent, fail, required, sh, writeText } from "../shared/common";
import { brainNote, loadAgentsConfig } from "../shared/agents-config";
import { resolvePrompt } from "../shared/prompts";
import { assertSkillsLoaded, clearSkillUnavailable } from "../shared/required-skills";
import {
  fenceViolations,
  FEATURE_MAP_PREFIX,
  parseRawDiff,
  uncommittedOutsidePrefix,
} from "../shared/feature-map-fence";

const PR_NUMBER = required("PR_NUMBER");
const BRANCH = required("BRANCH");

try {
  const preRunHead = sh("git rev-parse HEAD").trim();

  const config = loadAgentsConfig();
  clearSkillUnavailable();
  await sandcastle.run({
    name: `feature-map-pr-${PR_NUMBER}`,
    agent: agent(),
    sandbox: noSandbox(),
    logging: { type: "stdout" },
    promptFile: resolvePrompt("feature-map", { required: ["FEATURE_MAP_PREFIX", "BRANCH"] }),
    promptArgs: {
      PR_NUMBER,
      BRANCH,
      FEATURE_MAP_PREFIX,
      BASE_BRANCH: config.baseBranch,
      BRAIN_NOTE: brainNote(config),
    },
  });

  // Before the commit checks, so the agent's reason reaches fail().
  assertSkillsLoaded();

  const postRunHead = sh("git rev-parse HEAD").trim();
  const hasCommits = postRunHead !== preRunHead;

  // Nothing may be left uncommitted outside the feature map.
  const strayFiles = uncommittedOutsidePrefix(
    sh("git status --porcelain --untracked-files=all"),
  );
  if (strayFiles.length > 0) {
    fail(
      `Feature-map run left uncommitted changes outside ${FEATURE_MAP_PREFIX}: ${strayFiles.join(", ")}`,
    );
  }

  // Committed changes from this run must pass the fence. Measure only this run's commits,
  // not the PR's product-code changes, which already exist before preRunHead.
  if (hasCommits) {
    const changes = parseRawDiff(
      sh(`git diff --raw -z --no-renames ${preRunHead} ${postRunHead}`),
    );
    const violations = fenceViolations(changes);
    if (violations.length > 0) {
      fail(`Feature-map run broke the path fence: ${violations.join("; ")}`);
    }
  }

  writeText("has_commits.txt", hasCommits ? "true" : "false");

  console.log("Feature map run complete.");
  console.log(`Commit created: ${hasCommits ? "yes" : "no"}.`);
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

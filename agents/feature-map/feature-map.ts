import * as fs from "node:fs";
import * as path from "node:path";
import * as sandcastle from "@ai-hero/sandcastle";
import { noSandbox } from "@ai-hero/sandcastle/sandboxes/no-sandbox";
import {
  claudeAgent,
  fail,
  required,
  sh,
  writeText,
} from "../shared/common";
import {
  fenceViolations,
  FEATURE_MAP_PREFIX,
  parseRawDiff,
  uncommittedOutsidePrefix,
} from "../shared/feature-map-fence";
import { featureMapOutputSchema } from "../shared/feature-map-output";
import { runWithExtraction } from "../shared/run-with-extraction";

const PR_NUMBER = required("PR_NUMBER");
const BRANCH = required("BRANCH");

try {
  const preRunHead = sh("git rev-parse HEAD").trim();

  const result = await runWithExtraction({
    name: `feature-map-pr-${PR_NUMBER}`,
    agent: claudeAgent(),
    sandbox: noSandbox(),
    logging: { type: "stdout" },
    promptFile: path.join(import.meta.dirname, "prompt.md"),
    promptArgs: {
      PR_NUMBER,
      BRANCH,
      FEATURE_MAP_PREFIX,
    },
    output: sandcastle.Output.object({
      tag: "output",
      schema: featureMapOutputSchema,
    }),
    extractionPrompt: fs.readFileSync(
      path.join(import.meta.dirname, "extraction.md"),
      "utf8",
    ),
  });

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
  writeText("summary.md", result.output.summary);

  console.log("Feature map run complete.");
  console.log(`Commit created: ${hasCommits ? "yes" : "no"}.`);
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

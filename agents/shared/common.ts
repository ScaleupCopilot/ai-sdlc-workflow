import * as fs from "node:fs";
import * as path from "node:path";
import { execFileSync, execSync } from "node:child_process";
import type { StandardSchemaV1 } from "@standard-schema/spec";
import * as sandcastle from "@ai-hero/sandcastle";
import { loadAgentsConfig } from "./agents-config";

export const outputDir = (): string => process.env.OUTPUT_DIR ?? "/tmp";

export const required = (name: string): string => {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing required env var: ${name}`);
    process.exit(1);
  }
  return value;
};

/** The reason file finish-run.sh reads (via FAILURE_FILES) when the run fails. The YAML repeats this name. */
export const FAILURE_FILE_NAME = "failure_reason.txt";

/** Where a failure reason goes. Prompts get it as {{FAILURE_FILE}} so the agent can stop a run. */
export const failureFile = (): string => path.join(outputDir(), FAILURE_FILE_NAME);

export const fail = (message: string): never => {
  console.error(`\nFAILED: ${message}`);
  fs.mkdirSync(outputDir(), { recursive: true });
  fs.writeFileSync(failureFile(), message);
  process.exit(1);
};

/**
 * Throws the reason the agent wrote to the failure file, if it wrote one: the agent stopped
 * (say, a skill its prompt names did not load), so the script must not extract or publish its
 * output. The script's catch passes the reason to fail(), which fails the agent job.
 */
export const throwIfAgentStopped = (): void => {
  let reason = "";
  try {
    reason = fs.readFileSync(failureFile(), "utf8").trim();
  } catch {
    return;
  }
  if (reason) throw new Error(reason);
};

export const sh = (cmd: string): string =>
  execSync(cmd, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

export const safeSh = (cmd: string): string => {
  try {
    return sh(cmd);
  } catch {
    return "";
  }
};

/** Runs git with an argument array, so refs and branch names never pass through a shell. */
export const git = (args: string[]): string =>
  execFileSync("git", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });

/**
 * The ref agents compare against: the consumer's default branch on origin. The remote-tracking
 * ref exists after a full checkout, while a local branch of that name may not.
 */
export const baseRef = (): string => `origin/${loadAgentsConfig().baseBranch}`;

export const gh = (args: string[]): string =>
  execFileSync("gh", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });

/** Issue view the "Fetch issue context" workflow step writes to OUTPUT_DIR. The YAML repeats this name. */
export const ISSUE_CONTEXT_FILE = "issue_context.txt";

/** PR view the "Fetch PR view" workflow step writes to OUTPUT_DIR. The YAML repeats this name. */
export const PR_VIEW_FILE = "pr_view.txt";

/**
 * Reads a context file that an earlier workflow step wrote to OUTPUT_DIR. Returns "" when it
 * is missing. Agent scripts use this instead of calling `gh`, so the agent step needs no token.
 */
export const readContextFile = (filename: string): string => {
  try {
    return fs.readFileSync(path.join(outputDir(), filename), "utf8");
  } catch {
    return "";
  }
};

export const writeJson = (filename: string, value: unknown): void => {
  fs.mkdirSync(outputDir(), { recursive: true });
  fs.writeFileSync(
    path.join(outputDir(), filename),
    JSON.stringify(value, null, 2),
  );
};

export const writeText = (filename: string, value: string): void => {
  fs.mkdirSync(outputDir(), { recursive: true });
  fs.writeFileSync(path.join(outputDir(), filename), value);
};

/** Claude Code on the model the consumer's `.agents/config.yaml` sets, else DEFAULT_MODEL. */
export const claudeAgent = () =>
  sandcastle.claudeCode(loadAgentsConfig().model, {
    env: {
      CLAUDE_CODE_OAUTH_TOKEN: required("CLAUDE_CODE_OAUTH_TOKEN"),
    },
  });

export const standardSchema = <T>(
  validate: (value: unknown) => T,
): StandardSchemaV1<unknown, T> => ({
  "~standard": {
    version: 1,
    vendor: "sandcastle-agent-workflows",
    validate: (value: unknown) => {
      try {
        return { value: validate(value) };
      } catch (error) {
        return {
          issues: [
            {
              message:
                error instanceof Error ? error.message : "Validation failed",
            },
          ],
        };
      }
    },
  },
});

export const asRecord = (
  value: unknown,
  label: string,
): Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${label} must be an object`);
  }
  return value as Record<string, unknown>;
};

export const asString = (value: unknown, label: string): string => {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${label} must be a non-empty string`);
  }
  return value;
};

export const asOptionalString = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim().length > 0 ? value : undefined;

export const asArray = (value: unknown, label: string): unknown[] => {
  if (!Array.isArray(value)) {
    throw new Error(`${label} must be an array`);
  }
  return value;
};

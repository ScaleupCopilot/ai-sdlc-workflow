import * as fs from "node:fs";
import * as path from "node:path";
import { execFileSync, execSync } from "node:child_process";
import type { StandardSchemaV1 } from "@standard-schema/spec";
import * as sandcastle from "@ai-hero/sandcastle";
import { type AgentsSettings, loadAgentsConfig } from "./agents-config";
import { agentPluginsDir, readPluginManifest } from "./plugin-manifest";

export const outputDir = (): string => process.env.OUTPUT_DIR ?? "/tmp";

export const required = (name: string): string => {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing required env var: ${name}`);
    process.exit(1);
  }
  return value;
};

export const fail = (message: string): never => {
  console.error(`\nFAILED: ${message}`);
  fs.mkdirSync(outputDir(), { recursive: true });
  fs.writeFileSync(path.join(outputDir(), "failure_reason.txt"), message);
  process.exit(1);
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

/** Writes `value` to `filename` in OUTPUT_DIR and returns its absolute path (for a prompt arg). */
export const writeText = (filename: string, value: string): string => {
  fs.mkdirSync(outputDir(), { recursive: true });
  const file = path.join(outputDir(), filename);
  fs.writeFileSync(file, value);
  return file;
};

/** Single-quotes `value` for a POSIX shell, the way sandcastle quotes `--model`. */
export const shellQuote = (value: string): string => `'${value.replace(/'/g, "'\\''")}'`;

/**
 * The agent provider for this run, on the harness and model the consumer's `.agents/config.yaml`
 * sets (or `config`, when given). `claude` (the default) is Claude Code on
 * `CLAUDE_CODE_OAUTH_TOKEN`, with the plugins in the manifest at `pluginsDir` (default
 * AGENT_PLUGINS_DIR, else /opt/agent-plugins); a missing or malformed manifest throws.
 * `opencode` is the opencode CLI on `OPENCODE_API_KEY`; its skills come from the root-owned
 * opencode config (opencode-config.ts), so it reads no manifest here.
 */
export const agent = (
  config: Pick<AgentsSettings, "harness" | "model"> = loadAgentsConfig(),
  pluginsDir: string = agentPluginsDir(),
) => {
  if (config.harness === "opencode") {
    return sandcastle.opencode(config.model, {
      env: {
        OPENCODE_API_KEY: required("OPENCODE_API_KEY"),
      },
    });
  }
  const claude = sandcastle.claudeCode(config.model, {
    env: {
      CLAUDE_CODE_OAUTH_TOKEN: required("CLAUDE_CODE_OAUTH_TOKEN"),
    },
  });
  // The plugins load from the root-owned folder the install step wrote, one --plugin-dir each,
  // in manifest order. Read when the agent is built, so a run without its plugins fails before
  // any agent work. User settings are not a source: ~/.claude is writable by the consumer's
  // setup command, so its settings, skills and plugins must not load (only project and local,
  // which the workflow strips of repo-supplied settings before the agent runs).
  // Sandcastle builds the command and exposes no flag for this, so wrap buildPrintCommand.
  const pluginFlags = readPluginManifest(pluginsDir).plugins
    .map((plugin) => ` --plugin-dir ${shellQuote(plugin.dir)}`)
    .join("");
  const buildPrintCommand: typeof claude.buildPrintCommand = (args) => {
    const printCommand = claude.buildPrintCommand(args);
    const command = printCommand.command.replace(
      /^claude /,
      () => `claude --setting-sources project,local${pluginFlags} `,
    );
    // If the prefix ever stops matching, the flags are silently dropped and plugins/skills go
    // un-loaded. Fail loudly so a future sandcastle command-shape change surfaces here.
    if (command === printCommand.command) {
      throw new Error(
        `expected claude print command to start with "claude ", got: ${printCommand.command}`,
      );
    }
    return { ...printCommand, command };
  };
  return { ...claude, buildPrintCommand };
};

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

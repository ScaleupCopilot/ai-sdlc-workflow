// Fails a run, before the consumer's setup command, when the installed plugins don't provide a
// skill its prompt requires (promptSkills(): REQUIRED_SKILLS plus the consumer's declared skills).
// The agent job runs it after the plugin install:
//
//   agent-tsx agents/shared/check-required-skills.ts <prompt-id>[,<prompt-id>...] [<harness>]
//
// Args:
//   <prompt-id>  the prompts the run uses, comma-separated (triage: `triage-format,triage-dedupe`)
//   <harness>    `claude` or `opencode`; default: the resolved config's `harness:`
//                (AGENTS_CONFIG_DIR), else claude
// Env:
//   AGENT_PLUGINS_DIR  the plugins folder holding manifest.json, default /opt/agent-plugins
//   AGENTS_CONFIG_DIR  the root-owned config dir with the prompt overrides and the consumer's
//                      per-prompt additions (agents-config.json); unset means none
//
// On claude a skill is present when its plugin is installed and lists it. opencode loads skills
// by bare name only, so there it must also be the only installed plugin with that bare name. A
// consumer's replacement `prompt.md` for the id drops the central skills from the check, leaving
// only the skills it declares; with none, the check is skipped. An `append.md` alone changes nothing. Exits non-zero naming each missing skill and its plugin, and
// writes that reason to OUTPUT_DIR/failure_reason.txt (fail()).
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { parsePromptIds } from "./agent-plugins";
import { agentsConfigDir, HARNESS_NAMES, isHarness, readAgentsConfig, readPromptAdditions, type Harness } from "./agents-config";
import { fail } from "./common";
import { agentPluginsDir, readPluginManifest, type PluginManifest } from "./plugin-manifest";
import { consumerOverridePath, overrideFileName, type PromptId } from "./prompts";
import { REPO_SKILL_FOLDERS, REPO_SKILLS_PLUGIN } from "./repo-skills";
import { harnessSkillName, promptSkills, qualifiedName, type RequiredSkill } from "./required-skills";

export interface CheckRequiredSkillsInput {
  readonly id: PromptId;
  readonly harness: Harness;
  readonly manifest: PluginManifest;
  /** The config dir holding the prompt overrides; undefined means none. */
  readonly configDir: string | undefined;
  /** The skills the consumer declares for the id (`.agents/prompts/<id>/config.yaml`). */
  readonly added?: readonly RequiredSkill[];
}

export type CheckRequiredSkillsResult =
  | { readonly status: "skipped"; readonly reason: string }
  | { readonly status: "ok"; readonly checked: readonly string[] }
  | { readonly status: "failed"; readonly problems: readonly string[] };

/** Checks the prompt's required skills against the manifest. Pure apart from reading configDir. */
export const checkRequiredSkills = ({ id, harness, manifest, configDir, added = [] }: CheckRequiredSkillsInput): CheckRequiredSkillsResult => {
  const replaced = configDir !== undefined && fs.existsSync(path.join(configDir, overrideFileName(id, "prompt.md")));
  const skills = promptSkills(id, { replaced, added });
  if (replaced && skills.length === 0) {
    return {
      status: "skipped",
      reason: `${consumerOverridePath(id, "prompt.md")} replaces the ${id} prompt and declares no skills, so it decides which skills it uses`,
    };
  }
  const problems: string[] = [];
  const checked: string[] = [];
  for (const required of skills) {
    const name = qualifiedName(required);
    const plugin = manifest.plugins.find((candidate) => candidate.name === required.plugin);
    if (!plugin) {
      problems.push(`${name}: plugin ${required.plugin} is not installed`);
      continue;
    }
    if (!plugin.skills.includes(required.skill)) {
      problems.push(`${name}: plugin ${required.plugin} is installed but has no skill ${required.skill}`);
      continue;
    }
    if (harness === "opencode") {
      const providers = manifest.plugins.filter((candidate) => candidate.skills.includes(required.skill));
      if (providers.length > 1) {
        // repo-skills is generated from the repo's own skill folders, not listed in `plugins:`.
        const fix = providers.some((candidate) => candidate.name === REPO_SKILLS_PLUGIN)
          ? `rename the repo's own \`${required.skill}\` skill (in ${REPO_SKILL_FOLDERS.join(", ")}) on the default branch`
          : "remove the extra plugin from `plugins:`";
        problems.push(
          `${name}: opencode loads skills by bare name, and ${providers.length} installed plugins provide ` +
            `\`${required.skill}\` (${providers.map((candidate) => candidate.name).join(", ")}); ${fix}`,
        );
        continue;
      }
    }
    checked.push(harnessSkillName(required, harness));
  }
  return problems.length > 0 ? { status: "failed", problems } : { status: "ok", checked };
};

const isCli = process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isCli) {
  try {
    const [idsArg, harnessArg] = process.argv.slice(2);
    const usage = "usage: check-required-skills.ts <prompt-id>[,<prompt-id>...] [<harness>]";
    let ids: PromptId[];
    try {
      ids = parsePromptIds(idsArg);
    } catch (error) {
      throw new Error(`${usage}: ${error instanceof Error ? error.message : String(error)}`);
    }
    const configDir = agentsConfigDir();
    let harness: Harness;
    if (harnessArg !== undefined) {
      if (!isHarness(harnessArg)) throw new Error(`harness \`${harnessArg}\` must be one of: ${HARNESS_NAMES.join(", ")}`);
      harness = harnessArg;
    } else {
      harness = readAgentsConfig(configDir).harness;
    }
    const additions = readPromptAdditions(configDir);
    const manifest = readPluginManifest(agentPluginsDir());
    const failures: string[] = [];
    for (const id of ids) {
      const result = checkRequiredSkills({ id, harness, manifest, configDir, added: additions[id]?.skills });
      if (result.status === "skipped") {
        console.log(`Required-skill check skipped: ${result.reason}.`);
      } else if (result.status === "ok") {
        console.log(
          result.checked.length === 0
            ? `The ${id} prompt requires no skills.`
            : `The ${id} prompt's required skills are installed (${harness}): ${result.checked.join(", ")}`,
        );
      } else {
        failures.push(
          `The ${id} prompt needs skills the installed plugins don't provide (${harness}):\n` +
            result.problems.map((problem) => `  - ${problem}`).join("\n"),
        );
      }
    }
    if (failures.length > 0) fail(failures.join("\n"));
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
}

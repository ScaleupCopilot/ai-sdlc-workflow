// The skills each central prompt needs, and the runtime stop-and-report when one won't load.
//
// REQUIRED_SKILLS is the one table: check-required-skills.ts reads it before the setup command to
// fail a run whose plugins don't provide a required skill, and resolvePrompt() (prompts.ts) adds
// a "Required skills" block from it to the prompt. That block tells the agent to write
// SKILL_UNAVAILABLE_FILE to OUTPUT_DIR and stop if a skill won't load at runtime, and
// assertSkillsLoaded() fails the run on that file before any extraction or publish.
//
// A consumer that replaces a prompt (`.agents/prompts/<id>/prompt.md`) owns its skills, so that
// id gets neither the check nor the block. An `append.md` changes neither.
//
// Like prompts.ts, this module must not import `yaml`, nor common.ts (sandcastle): the resolver
// and the check CLI load it.
import * as fs from "node:fs";
import * as path from "node:path";
import { AGENT_SKILLS_PLUGIN, type Harness } from "./agents-config";
import type { PromptId } from "./prompts";

/** A skill a prompt needs: its plugin and bare skill name. Claude names it `plugin:skill`. */
export interface RequiredSkill {
  readonly plugin: string;
  readonly skill: string;
}

const skill = (plugin: string, name: string): RequiredSkill => ({ plugin, skill: name });

/** Each central prompt's required skills, in the order the prompt uses them. */
export const REQUIRED_SKILLS: Readonly<Record<PromptId, readonly RequiredSkill[]>> = {
  plan: [skill("compound-engineering", "ce-plan")],
  implement: [skill("compound-engineering", "ce-work"), skill("mattpocock-skills", "pr")],
  "implement-pr": [skill("compound-engineering", "ce-work")],
  review: [skill("compound-engineering", "ce-code-review"), skill("ponytail", "ponytail-review")],
  "bug-fix": [skill("compound-engineering", "ce-debug"), skill("mattpocock-skills", "pr")],
  "feature-map": [skill(AGENT_SKILLS_PLUGIN, "build-feature-map")],
  "triage-format": [skill(AGENT_SKILLS_PLUGIN, "build-ticket")],
  verify: [],
  "update-branch": [],
  "triage-dedupe": [],
};

/** `plugin:skill`, the qualified name Claude Code loads a plugin skill by. */
export const qualifiedName = (required: RequiredSkill): string => `${required.plugin}:${required.skill}`;

/** The name the harness loads the skill by: `plugin:skill` on claude, the bare name on opencode. */
export const harnessSkillName = (required: RequiredSkill, harness: Harness): string =>
  harness === "opencode" ? required.skill : qualifiedName(required);

/** The file the agent writes to OUTPUT_DIR when a required skill won't load. */
export const SKILL_UNAVAILABLE_FILE = "skill-unavailable.txt";

/**
 * Where the agent writes SKILL_UNAVAILABLE_FILE: OUTPUT_DIR, else /tmp, the same default as
 * common.ts outputDir() (not imported, to keep sandcastle out of this module).
 */
export const skillUnavailablePath = (env: NodeJS.ProcessEnv = process.env): string =>
  path.join(env.OUTPUT_DIR ?? "/tmp", SKILL_UNAVAILABLE_FILE);

/** The heading of the block resolvePrompt() adds. */
export const REQUIRED_SKILLS_HEADING = "## Required skills";

/**
 * The block resolvePrompt() adds to a central prompt with required skills, naming each skill the
 * way `harness` loads it and the absolute path to write if one won't load. Null when the prompt
 * needs no skills.
 */
export const requiredSkillsBlock = (
  id: PromptId,
  harness: Harness,
  unavailablePath: string = skillUnavailablePath(),
): string | null => {
  const skills = REQUIRED_SKILLS[id];
  if (skills.length === 0) return null;
  return [
    REQUIRED_SKILLS_HEADING,
    "",
    "This task needs these skills. Load each one with the Skill tool when the steps above call for it:",
    "",
    ...skills.map((required) => `- \`${harnessSkillName(required, harness)}\``),
    "",
    "These are the exact names to load on this runner: do not try other spellings of them or " +
      "substitute other skills.",
    "",
    "If a required skill is not available or fails to load, do not do the task without it and do " +
      `not substitute another skill. Write \`${unavailablePath}\` with the name of each skill that ` +
      "did not load and the error you saw, then stop. The run fails and nothing is posted.",
    "",
  ].join("\n");
};

/**
 * Removes a SKILL_UNAVAILABLE_FILE left in OUTPUT_DIR by an earlier run, so only this run's
 * report can fail it. Every agent calls this right before its produce run.
 */
export const clearSkillUnavailable = (file: string = skillUnavailablePath()): void => {
  fs.rmSync(file, { force: true });
};

/** Longest part of the agent's SKILL_UNAVAILABLE_FILE quoted in the failure. */
const MAX_REASON_CHARS = 1000;

/**
 * Throws when the agent reported a required skill it could not load (SKILL_UNAVAILABLE_FILE in
 * OUTPUT_DIR), quoting its report. Every agent calls this right after its produce run, before any
 * extraction, commit check or publish, so the run fails with the agent's reason.
 */
export const assertSkillsLoaded = (file: string = skillUnavailablePath()): void => {
  let report: string;
  try {
    report = fs.readFileSync(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  const reason = report.trim().slice(0, MAX_REASON_CHARS) || "(the file is empty)";
  throw new Error(`The agent stopped because a required skill did not load: ${reason}`);
};

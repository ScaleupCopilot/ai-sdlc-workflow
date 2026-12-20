// Which plugins and skills an agent run installs.
//
// A central prompt needs the plugins of its REQUIRED_SKILLS, plus INSTALLED_EXTRAS: plugins and
// agent-skills skills the run has without the prompt requiring them. A consumer that overrides a
// prompt may add plugins and required skills for it in `.agents/prompts/<id>/config.yaml`
// (PromptAdditions; the resolver reads and checks it on the default branch, checkPromptAdditions).
//
// selectInstall() turns that into the install step's list: from the resolved plugin list
// (REQUIRED_PLUGINS, replaced by name by the global `plugins:`, then the global extras) it keeps the
// central plugins the run's prompts need and every global extra, then applies the prompts'
// own plugins, each replacing an entry with its name. Every other central plugin is skipped. It
// also names the agent-skills skills to generate; with brain on, the install adds brain-page,
// where the `brain` command runs from.
//
// Like prompts.ts, this module must not import `yaml`, nor common.ts (sandcastle).
import {
  AGENT_SKILLS_PLUGIN,
  formatPluginEntry,
  isAgentSkillsName,
  REQUIRED_PLUGINS,
  REPO_SKILLS_PLUGIN,
  type PluginEntry,
  type PromptAdditions,
  type PromptAdditionsMap,
} from "./agents-config";
import { isPromptId, PROMPT_IDS, type PromptId } from "./prompts";
import { qualifiedName, REQUIRED_SKILLS, type RequiredSkill } from "./required-skills";

/** What a prompt's run installs without requiring it: plugin names, and agent-skills skill names. */
export interface InstalledExtras {
  readonly plugins: readonly string[];
  readonly skills: readonly string[];
}

const NONE: InstalledExtras = { plugins: [], skills: [] };
/** Library docs lookup (Context7), for the agents that read or write code. */
const READS_CODE: InstalledExtras = { plugins: [], skills: ["find-docs"] };
/** ponytail's session hook keeps the code the agent writes lean. */
const WRITES_CODE: InstalledExtras = { plugins: ["ponytail"], skills: ["find-docs"] };

/** Each central prompt's installed extras. */
export const INSTALLED_EXTRAS: Readonly<Record<PromptId, InstalledExtras>> = {
  plan: READS_CODE,
  implement: WRITES_CODE,
  "implement-pr": WRITES_CODE,
  "bug-fix": WRITES_CODE,
  review: READS_CODE,
  verify: NONE,
  "update-branch": NONE,
  "feature-map": NONE,
  "triage-format": NONE,
  "triage-dedupe": NONE,
};

/** Where a consumer declares a prompt's additions, for messages. */
export const promptConfigPath = (id: PromptId): string => `.agents/prompts/${id}/config.yaml`;

/**
 * Parses the install step's and the skill check's prompt-id argument: one id, or several joined by
 * commas (triage runs `triage-format,triage-dedupe`). Throws naming a bad or repeated id.
 */
export const parsePromptIds = (text: string | undefined): PromptId[] => {
  const ids: PromptId[] = [];
  for (const raw of (text ?? "").split(",")) {
    const id = raw.trim();
    if (!isPromptId(id)) {
      throw new Error(`\`${id}\` is not a prompt id (expected <id>[,<id>...]; ids: ${PROMPT_IDS.join(", ")})`);
    }
    if (ids.includes(id)) throw new Error(`prompt id \`${id}\` is listed twice`);
    ids.push(id);
  }
  return ids;
};

const CENTRAL_PLUGINS: ReadonlySet<string> = new Set(REQUIRED_PLUGINS.map((entry) => entry.plugin));

/** What the install step installs for a run. */
export interface AgentInstall {
  /** The plugins to fetch, in install order. */
  readonly entries: readonly PluginEntry[];
  /** The agent-skills skills to generate, before brain-page (added when brain is on). */
  readonly agentSkills: readonly string[];
}

/**
 * The plugins and agent-skills skills a run of `ids` installs, from the resolved plugin list
 * `plugins` and the consumer's `additions`. `repoSkillCopies` names the agent-skills skills the repo
 * committed copies of: the resolver skips those copies, so every agent gets the workflow's copy in
 * their place. Throws when two of the ids add the same plugin name from different sources.
 */
export const selectInstall = (
  plugins: readonly PluginEntry[],
  ids: readonly PromptId[],
  additions: PromptAdditionsMap,
  repoSkillCopies: readonly string[] = [],
): AgentInstall => {
  // A Map keeps insertion order, and set() on an existing name replaces it in place.
  const table = new Map(plugins.map((entry) => [entry.plugin, entry]));
  const addedBy = new Map<string, PromptId>();
  const needed = new Set<string>();
  const agentSkills = new Set<string>(repoSkillCopies);
  const use = (skill: RequiredSkill): void => {
    if (skill.plugin === AGENT_SKILLS_PLUGIN) agentSkills.add(skill.skill);
    else needed.add(skill.plugin);
  };
  for (const id of ids) {
    REQUIRED_SKILLS[id].forEach(use);
    INSTALLED_EXTRAS[id].plugins.forEach((name) => needed.add(name));
    INSTALLED_EXTRAS[id].skills.forEach((name) => agentSkills.add(name));
    const added = additions[id];
    if (!added) continue;
    for (const entry of added.plugins) {
      // addedBy limits the conflict check to two prompts adding one name; replacing a global entry is fine.
      const other = addedBy.get(entry.plugin);
      const current = table.get(entry.plugin);
      if (other && current && formatPluginEntry(current) !== formatPluginEntry(entry)) {
        throw new Error(
          `${promptConfigPath(other)} and ${promptConfigPath(id)} run in one job but add plugin ${entry.plugin} ` +
            `from different sources (${formatPluginEntry(current)}, ${formatPluginEntry(entry)}); use one entry`,
        );
      }
      addedBy.set(entry.plugin, id);
      table.set(entry.plugin, entry);
      needed.add(entry.plugin);
    }
    added.skills.forEach(use);
  }
  return {
    entries: [...table.values()].filter((entry) => needed.has(entry.plugin) || !CENTRAL_PLUGINS.has(entry.plugin)),
    agentSkills: [...agentSkills],
  };
};

export interface PromptAdditionsContext {
  /** The resolved plugin list (REQUIRED_PLUGINS merged with the global `plugins:`). */
  readonly plugins: readonly PluginEntry[];
  readonly brain: boolean;
  /** The names of the consumer repo's own skills (the repo-skills plugin). */
  readonly repoSkills: readonly string[];
  /** Whether `.agents/prompts/<id>/` also has a prompt.md or append.md. */
  readonly hasPromptFile: boolean;
}

/**
 * The problems with a prompt's additions, each naming its config file and entry; none when they
 * are valid. Each skill's plugin must be installed for that agent: in the resolved plugin list (a
 * central plugin the prompt doesn't need is then installed for it), in the file's own `plugins:`,
 * or a generated plugin that has the skill. Additions need a prompt.md or append.md beside them.
 */
export const checkPromptAdditions = (id: PromptId, additions: PromptAdditions, context: PromptAdditionsContext): string[] => {
  const file = promptConfigPath(id);
  const problems: string[] = [];
  if (!context.hasPromptFile) {
    problems.push(`${file}: needs a prompt.md or append.md in .agents/prompts/${id}/; additions apply only to an overridden prompt`);
  }
  const available = new Set([...context.plugins, ...additions.plugins].map((entry) => entry.plugin));
  additions.skills.forEach((skill, index) => {
    const entry = `${file}: \`skills[${index}]\` \`${qualifiedName(skill)}\``;
    if (skill.plugin === AGENT_SKILLS_PLUGIN) {
      if (!isAgentSkillsName(skill.skill, context.brain)) {
        const brainHint = skill.skill.startsWith("brain-") ? " (brain skills need `brain: true`)" : "";
        problems.push(`${entry}: ${AGENT_SKILLS_PLUGIN} has no skill ${skill.skill}${brainHint}`);
      }
    } else if (skill.plugin === REPO_SKILLS_PLUGIN) {
      if (!context.repoSkills.includes(skill.skill)) {
        problems.push(`${entry}: the repo has no skill ${skill.skill} of its own on the default branch`);
      }
    } else if (!available.has(skill.plugin)) {
      problems.push(
        `${entry}: plugin ${skill.plugin} is not installed for ${id}; add it to \`plugins:\` in this file or in .agents/config.yaml`,
      );
    }
  });
  return problems;
};

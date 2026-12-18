// Installing the vendored skills from `skills/` into a consumer repo's `.claude/skills/`, so an
// interactive Claude Code session there can use them. Only the --skills-only mode of `setup` calls
// this; a normal run never touches skills. planSkills only reads; applyFiles (files.mjs) writes.
import * as fs from "node:fs";
import * as path from "node:path";

/** @typedef {import("./files.mjs").Action} Action */

/** The vendored skills shipped with this package. Mirrors TEMPLATES in shims.mjs. */
export const skillsSourceDir = () => path.join(import.meta.dirname, "..", "skills");

/**
 * The sub-directories of `srcDir` that hold a `SKILL.md`, sorted. A missing `srcDir` yields none.
 * @param {string} srcDir
 * @returns {string[]}
 */
export const listSkills = (srcDir) => {
  /** @type {fs.Dirent[]} */
  let entries;
  try {
    entries = fs.readdirSync(srcDir, { withFileTypes: true });
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === "ENOENT") return [];
    throw error;
  }
  return entries
    .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(srcDir, entry.name, "SKILL.md")))
    .map((entry) => entry.name)
    .sort();
};

/** Every file under `dir`, as repo-relative paths with `/` separators, sorted. @param {string} dir */
const filesUnder = (dir) =>
  fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join("/"))
    .sort();

/**
 * One Action per file of every vendored skill, targeting `.claude/skills/<skill>/<relpath>` in the
 * consumer repo. Each is `create` (new), `update` (content differs) or `unchanged`, by content
 * compare — a re-run refreshes the repo's skills to the vendored version.
 * @param {string} repoDir
 * @param {string} [srcDir]
 * @returns {Action[]}
 */
export const planSkills = (repoDir, srcDir = skillsSourceDir()) => {
  /** @type {Action[]} */
  const actions = [];
  for (const skill of listSkills(srcDir)) {
    const skillDir = path.join(srcDir, skill);
    for (const rel of filesUnder(skillDir)) {
      const content = fs.readFileSync(path.join(skillDir, rel), "utf8");
      const target = `.claude/skills/${skill}/${rel}`;
      let existing = null;
      try {
        existing = fs.readFileSync(path.join(repoDir, ...target.split("/")), "utf8");
      } catch (error) {
        if (/** @type {NodeJS.ErrnoException} */ (error).code !== "ENOENT") throw error;
      }
      if (existing === null) actions.push({ path: target, kind: "create", content });
      else if (existing === content) actions.push({ path: target, kind: "unchanged" });
      else actions.push({ path: target, kind: "update", content });
    }
  }
  return actions;
};

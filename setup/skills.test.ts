// Run: npx tsx --test setup/skills.test.ts
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { applyFiles } from "./files.mjs";
import { listSkills, planSkills, skillsSourceDir } from "./skills.mjs";

const tempDir = (prefix: string) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));

const write = (dir: string, rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), text);
};

const read = (dir: string, rel: string) => fs.readFileSync(path.join(dir, rel), "utf8");

type Action = import("./files.mjs").Action;
const byPath = (actions: Action[]) => Object.fromEntries(actions.map((a) => [a.path, a]));

/** A small two-skill fixture source tree, plus a non-skill dir that must be ignored. */
const fixtureSource = () => {
  const src = tempDir("skills-src-");
  write(src, "build-ticket/SKILL.md", "# build-ticket\n");
  write(src, "build-ticket/templates/bug.md", "bug\n");
  write(src, "build-feature-map/SKILL.md", "# build-feature-map\n");
  write(src, "not-a-skill/notes.md", "no SKILL.md here\n");
  return src;
};

describe("skillsSourceDir", () => {
  it("points at the repo's skills/ directory, which has real skills", () => {
    const dir = skillsSourceDir();
    assert.equal(path.basename(dir), "skills");
    const names = listSkills(dir);
    assert.ok(names.includes("build-ticket"), names.join(", "));
    assert.ok(names.includes("build-feature-map"), names.join(", "));
  });
});

describe("listSkills", () => {
  it("returns only sub-directories that contain a SKILL.md, sorted", () => {
    const src = fixtureSource();
    assert.deepEqual(listSkills(src), ["build-feature-map", "build-ticket"]);
  });

  it("returns an empty list for a missing source dir", () => {
    assert.deepEqual(listSkills(path.join(os.tmpdir(), "does-not-exist-" + Date.now())), []);
  });
});

describe("planSkills", () => {
  it("creates every skill file under .claude/skills/<skill>/ in a fresh repo", () => {
    const src = fixtureSource();
    const repo = tempDir("skills-repo-");
    const actions = planSkills(repo, src);
    const plan = byPath(actions);
    assert.ok(actions.every((a) => a.kind === "create"), JSON.stringify(actions));
    assert.ok(plan[".claude/skills/build-ticket/SKILL.md"]);
    assert.ok(plan[".claude/skills/build-ticket/templates/bug.md"]);
    assert.ok(plan[".claude/skills/build-feature-map/SKILL.md"]);
    // The non-skill directory is not installed.
    assert.ok(!Object.keys(plan).some((p) => p.includes("not-a-skill")));
  });

  it("reports unchanged on a second pass after applying", () => {
    const src = fixtureSource();
    const repo = tempDir("skills-repo-");
    applyFiles(repo, planSkills(repo, src));
    assert.equal(read(repo, ".claude/skills/build-ticket/SKILL.md"), "# build-ticket\n");

    const again = planSkills(repo, src);
    assert.ok(again.every((a) => a.kind === "unchanged"), JSON.stringify(again.filter((a) => a.kind !== "unchanged")));
  });

  it("reports update when a destination file's content differs", () => {
    const src = fixtureSource();
    const repo = tempDir("skills-repo-");
    applyFiles(repo, planSkills(repo, src));
    write(repo, ".claude/skills/build-ticket/SKILL.md", "# edited locally\n");

    const plan = byPath(planSkills(repo, src));
    assert.equal(plan[".claude/skills/build-ticket/SKILL.md"].kind, "update");
    assert.equal(plan[".claude/skills/build-feature-map/SKILL.md"].kind, "unchanged");

    applyFiles(repo, planSkills(repo, src));
    assert.equal(read(repo, ".claude/skills/build-ticket/SKILL.md"), "# build-ticket\n");
  });

  it("writes nothing when it is only planned", () => {
    const src = fixtureSource();
    const repo = tempDir("skills-repo-");
    planSkills(repo, src);
    assert.equal(fs.existsSync(path.join(repo, ".claude")), false);
  });
});

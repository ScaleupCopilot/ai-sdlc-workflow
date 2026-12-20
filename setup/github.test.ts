// Run: npx tsx --test setup/github.test.ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { InputClosed, askForMissing } from "./ask.mjs";
import {
  checkReadiness,
  checkRef,
  createLabels,
  planLabels,
  remoteRepos,
  resolveRepo,
  setSecret,
  setVariable,
} from "./github.mjs";
import { CENTRAL_REPO, LABELS } from "./manifest.mjs";

type Result = { code: number; stdout: string; stderr: string };
type Call = { args: string[]; input?: string };

const ok = (stdout = ""): Result => ({ code: 0, stdout, stderr: "" });
const fail = (stderr: string, code = 1): Result => ({ code, stdout: "", stderr });

/**
 * A fake `gh` that records every call and answers from a table keyed on the args joined by
 * spaces. A key ending in `*` matches by prefix. An unmatched call fails loudly.
 */
const fakeGh = (table: Record<string, Result> = {}) => {
  const calls: Call[] = [];
  const run = (args: string[], opts?: { input?: string }): Result => {
    calls.push({ args, input: opts?.input });
    const key = args.join(" ");
    if (key in table) return table[key];
    for (const [pattern, result] of Object.entries(table)) {
      if (pattern.endsWith("*") && key.startsWith(pattern.slice(0, -1))) return result;
    }
    return fail(`fake gh: no answer for \`${key}\``, 99);
  };
  return Object.assign(run, { calls });
};

const R = "acme/widgets";
const orgRepo = { nameWithOwner: R, owner: "acme", isInOrganization: true, visibility: "PRIVATE", defaultBranch: "main" };
const userRepo = { ...orgRepo, nameWithOwner: "ian/widgets", owner: "ian", isInOrganization: false };
const SENTINEL = "sk-SENTINEL-do-not-leak-1234";

const names = (...list: string[]) => ok(JSON.stringify(list.map((name) => ({ name }))));

/** Every gh call except `repo view` and `api` must name the repo. */
const assertRepoOnEveryCall = (calls: Call[], repo: string) => {
  for (const { args } of calls) {
    if (args[0] === "api" || (args[0] === "repo" && args[1] === "view")) continue;
    const at = args.indexOf("--repo");
    assert.ok(at >= 0 && args[at + 1] === repo, `missing --repo ${repo} in \`${args.join(" ")}\``);
  }
};

const assertNoSentinel = (calls: Call[], ...values: unknown[]) => {
  for (const { args } of calls) assert.ok(!args.join(" ").includes(SENTINEL), `sentinel in args: ${args.join(" ")}`);
  for (const value of values) assert.ok(!JSON.stringify(value).includes(SENTINEL), "sentinel in a returned value");
};

describe("resolveRepo", () => {
  it("reads the repo from gh repo view", () => {
    const gh = fakeGh({
      "repo view --json nameWithOwner,owner,isInOrganization,visibility,defaultBranchRef": ok(
        JSON.stringify({
          nameWithOwner: R,
          owner: { id: "x", login: "acme" },
          isInOrganization: true,
          visibility: "PRIVATE",
          defaultBranchRef: { name: "main" },
        }),
      ),
    });
    assert.deepEqual(resolveRepo(gh), orgRepo);
  });

  it("throws one clear error when there is no repo", () => {
    const gh = fakeGh({ "repo view*": fail("no git remotes found\nmore detail") });
    assert.throws(
      () => resolveRepo(gh),
      (error: Error) =>
        error.message ===
        "Could not find the GitHub repo for this checkout: no git remotes found. Run setup from inside a GitHub repo, with `gh auth login` done.",
    );
  });
});

describe("resolveRepo: several remotes", () => {
  const JSON_FIELDS = "--json nameWithOwner,owner,isInOrganization,visibility,defaultBranchRef";
  const view = ok(JSON.stringify({ nameWithOwner: R, owner: { login: "acme" }, isInOrganization: true, visibility: "PRIVATE", defaultBranchRef: { name: "main" } }));
  const forkRemotes = [
    "origin\tgit@github.com:acme/widgets.git (fetch)",
    "origin\tgit@github.com:acme/widgets.git (push)",
    "upstream\thttps://github.com/upstream/widgets (fetch)",
    "upstream\thttps://github.com/upstream/widgets (push)",
  ].join("\n");

  it("lists each fetched repo once, whatever the URL form", () => {
    assert.deepEqual(remoteRepos(forkRemotes), ["acme/widgets", "upstream/widgets"]);
    assert.deepEqual(remoteRepos("a\tssh://git@github.com/Acme/Widgets.git (fetch)\nb\tgit@github.com:acme/widgets (fetch)"), ["acme/widgets"]);
    assert.deepEqual(remoteRepos(""), []);
  });

  it("uses --repo as given, without asking gh to choose", () => {
    const gh = fakeGh({ [`repo view ${R} ${JSON_FIELDS}`]: view });
    assert.equal(resolveRepo(gh, { repo: R, remoteOutput: forkRemotes }).nameWithOwner, R);
    assert.equal(gh.calls.length, 1);
  });

  it("uses the gh default repo when remotes point at several repos", () => {
    const gh = fakeGh({ "repo set-default --view": ok(`${R}\n`), [`repo view ${R} ${JSON_FIELDS}`]: view });
    assert.equal(resolveRepo(gh, { remoteOutput: forkRemotes }).nameWithOwner, R);
  });

  it("stops and asks for --repo when there are several repos and no gh default", () => {
    const gh = fakeGh({ "repo set-default --view": fail("no default repository has been set") });
    assert.throws(() => resolveRepo(gh, { remoteOutput: forkRemotes }), /several repos \(acme\/widgets, upstream\/widgets\)\. Pass --repo owner\/name/);
    assert.ok(!gh.calls.some((call) => call.args[1] === "view"));
  });
});

describe("checkRef", () => {
  const key = `api repos/${CENTRAL_REPO}/commits/v1 --silent`;
  it("is ok when the ref resolves", () => {
    assert.equal(checkRef(fakeGh({ [key]: ok() }), "v1"), "ok");
  });
  it("is missing on a 404", () => {
    assert.equal(checkRef(fakeGh({ [key]: fail("gh: Not Found (HTTP 404)") }), "v1"), "missing");
  });
  it("is missing on a 422 No commit found", () => {
    assert.equal(checkRef(fakeGh({ [key]: fail("gh: No commit found for SHA: v1 (HTTP 422)") }), "v1"), "missing");
  });
  it("is unknown on a network error", () => {
    const stderr = 'error connecting to api.github.com\ncheck your internet connection or https://githubstatus.com';
    assert.equal(checkRef(fakeGh({ [key]: fail(stderr) }), "v1"), "unknown");
  });
});

describe("planLabels", () => {
  const key = `label list --repo ${R} --limit 1000 --json name`;
  it("plans only the labels that are missing, comparing names case-insensitively", () => {
    const gh = fakeGh({ [key]: names("agent:review", "BUG", "agent-verified", "help wanted") });
    const plan = planLabels(gh, orgRepo);
    assert.equal(plan.status, "ok");
    if (plan.status !== "ok") return;
    assert.equal(plan.toCreate.length, LABELS.length - 3);
    assert.deepEqual(plan.existing.sort(), ["agent-verified", "agent:review", "bug"]);
    assert.ok(!plan.toCreate.some((label) => ["agent:review", "bug", "agent-verified"].includes(label.name)));
    assert.equal(gh.calls.length, 1, "lists once and edits nothing");
  });

  it("is unknown when the list fails", () => {
    const plan = planLabels(fakeGh({ [key]: fail("HTTP 403: Resource not accessible") }), orgRepo);
    assert.equal(plan.status, "unknown");
  });
});

describe("createLabels", () => {
  it("creates, skips an existing label, and reports other failures", () => {
    const [a, b, c] = LABELS;
    const gh = fakeGh({
      [`label create ${a.name}*`]: ok(),
      [`label create ${b.name}*`]: fail(`label with name "${b.name}" already exists; use \`--force\` to update its color and description`),
      [`label create ${c.name}*`]: fail("HTTP 403: Resource not accessible by integration"),
    });
    const results = createLabels(gh, orgRepo, [a, b, c]);
    assert.deepEqual(
      results.map(({ name, result }) => ({ name, result })),
      [
        { name: a.name, result: "created" },
        { name: b.name, result: "skipped" },
        { name: c.name, result: "failed" },
      ],
    );
    assert.match(results[2].reason ?? "", /403/);
    for (const [i, label] of [a, b, c].entries()) {
      assert.deepEqual(gh.calls[i].args, [
        "label", "create", label.name, "--repo", R, "--color", label.color, "--description", label.description,
      ]);
    }
    assertRepoOnEveryCall(gh.calls, R);
  });
});

const VARS = `variable list --repo ${R} --json name`;
const SECRETS = `secret list --repo ${R} --json name`;
const VAR_GET = `variable get AGENT_APP_CLIENT_ID --repo ${R}`;
const INSTALLS = "api orgs/acme/installations --paginate*";
const tsv = (...rows: [string, string][]) => ok(rows.map((row) => row.join("\t")).join("\n") + "\n");

describe("checkReadiness: variable and secrets", () => {
  it("marks each secret present or missing from the listing", () => {
    const gh = fakeGh({
      [VARS]: names("AGENT_APP_CLIENT_ID", "OTHER"),
      [SECRETS]: names("CLAUDE_CODE_OAUTH_TOKEN"),
      [VAR_GET]: ok("Iv1.abc\n"),
      [INSTALLS]: tsv(["Iv1.abc", "all"]),
    });
    const readiness = checkReadiness(gh, orgRepo, "claude");
    assert.deepEqual(readiness.variables, { AGENT_APP_CLIENT_ID: "present" });
    assert.deepEqual(readiness.secrets, { AGENT_APP_PRIVATE_KEY: "missing", CLAUDE_CODE_OAUTH_TOKEN: "present" });
    assertRepoOnEveryCall(gh.calls, R);
  });

  it("checks the opencode secret, not the claude one, on harness opencode", () => {
    const gh = fakeGh({
      [VARS]: names("AGENT_APP_CLIENT_ID"),
      [SECRETS]: names("OPENCODE_API_KEY"),
      [VAR_GET]: ok("Iv1.abc\n"),
      [INSTALLS]: tsv(["Iv1.abc", "all"]),
    });
    const readiness = checkReadiness(gh, orgRepo, "opencode");
    assert.deepEqual(readiness.secrets, { AGENT_APP_PRIVATE_KEY: "missing", OPENCODE_API_KEY: "present" });
    assert.ok(!("CLAUDE_CODE_OAUTH_TOKEN" in readiness.secrets));
  });

  it("marks everything from a failed listing unknown, not missing", () => {
    const gh = fakeGh({
      [VARS]: fail("HTTP 403: Resource not accessible by integration"),
      [SECRETS]: fail("HTTP 403: Resource not accessible by integration"),
      [VAR_GET]: fail("HTTP 403"),
    });
    const readiness = checkReadiness(gh, orgRepo, "claude");
    assert.deepEqual(readiness.variables, { AGENT_APP_CLIENT_ID: "unknown" });
    assert.deepEqual(readiness.secrets, { AGENT_APP_PRIVATE_KEY: "unknown", CLAUDE_CODE_OAUTH_TOKEN: "unknown" });
    assert.equal(readiness.app, "unknown");
  });

  it("marks a missing variable missing", () => {
    const gh = fakeGh({ [VARS]: names(), [SECRETS]: names(), [VAR_GET]: fail("variable AGENT_APP_CLIENT_ID was not found") });
    assert.deepEqual(checkReadiness(gh, orgRepo, "claude").variables, { AGENT_APP_CLIENT_ID: "missing" });
  });
});

describe("checkReadiness: App", () => {
  const base = { [VARS]: names("AGENT_APP_CLIENT_ID"), [SECRETS]: names(), [VAR_GET]: ok("Iv1.abc\n") };

  it("is unknown for a user-owned repo, without listing installations", () => {
    const gh = fakeGh({
      [`variable list --repo ian/widgets --json name`]: names("AGENT_APP_CLIENT_ID"),
      [`secret list --repo ian/widgets --json name`]: names(),
    });
    assert.equal(checkReadiness(gh, userRepo, "claude").app, "unknown");
    assert.ok(!gh.calls.some(({ args }) => args[0] === "api"), "no installations call");
    assert.ok(!gh.calls.some(({ args }) => args.join(" ").includes("user/installations")));
  });

  it("is installed when the org's matching installation covers all repos", () => {
    const gh = fakeGh({ ...base, [INSTALLS]: tsv(["Iv1.other", "selected"], ["Iv1.abc", "all"]) });
    assert.equal(checkReadiness(gh, orgRepo, "claude").app, "installed");
    assert.ok(!gh.calls.some(({ args }) => args.join(" ").includes("user/installations")));
    assertRepoOnEveryCall(gh.calls, R);
  });

  it("is unknown when the matching installation covers selected repos", () => {
    const gh = fakeGh({ ...base, [INSTALLS]: tsv(["Iv1.abc", "selected"]) });
    assert.equal(checkReadiness(gh, orgRepo, "claude").app, "unknown");
  });

  it("is not installed when the org listing has no match", () => {
    const gh = fakeGh({ ...base, [INSTALLS]: tsv(["Iv1.other", "all"]) });
    assert.equal(checkReadiness(gh, orgRepo, "claude").app, "not installed");
  });

  it("is not installed when the org has no installations at all", () => {
    const gh = fakeGh({ ...base, [INSTALLS]: ok("") });
    assert.equal(checkReadiness(gh, orgRepo, "claude").app, "not installed");
  });

  it("is unknown when the org listing is forbidden", () => {
    const gh = fakeGh({ ...base, [INSTALLS]: fail("gh: You must be an organization owner (HTTP 403)") });
    assert.equal(checkReadiness(gh, orgRepo, "claude").app, "unknown");
  });

  it("is unknown when the client id variable is missing", () => {
    const gh = fakeGh({ ...base, [VARS]: names(), [VAR_GET]: fail("variable AGENT_APP_CLIENT_ID was not found") });
    assert.equal(checkReadiness(gh, orgRepo, "claude").app, "unknown");
    assert.ok(!gh.calls.some(({ args }) => args[0] === "api"), "no installations call");
  });
});

describe("setVariable and setSecret", () => {
  it("pass the value on stdin only, and keep it out of the reason", () => {
    const gh = fakeGh({
      [`variable set AGENT_APP_CLIENT_ID --repo ${R}`]: ok(),
      [`secret set CLAUDE_CODE_OAUTH_TOKEN --repo ${R}`]: fail(`HTTP 403 while setting ${SENTINEL}`),
    });
    assert.deepEqual(setVariable(gh, orgRepo, "AGENT_APP_CLIENT_ID", "Iv1.abc"), { ok: true });
    const result = setSecret(gh, orgRepo, "CLAUDE_CODE_OAUTH_TOKEN", SENTINEL);
    assert.equal(result.ok, false);
    assert.match(result.reason ?? "", /403/);
    assert.deepEqual(gh.calls.map((call) => call.input), ["Iv1.abc", SENTINEL]);
    assertNoSentinel(gh.calls, result);
    assertRepoOnEveryCall(gh.calls, R);
  });
});

describe("askForMissing", () => {
  const PEM = "-----BEGIN RSA PRIVATE KEY-----\nMIIabc\n-----END RSA PRIVATE KEY-----\n";
  const allMissing = {
    app: "unknown",
    variables: { AGENT_APP_CLIENT_ID: "missing" },
    secrets: { AGENT_APP_PRIVATE_KEY: "missing", CLAUDE_CODE_OAUTH_TOKEN: "missing" },
  } as const;
  const setAll = () =>
    fakeGh({
      [`variable set AGENT_APP_CLIENT_ID --repo ${R}`]: ok(),
      [`secret set AGENT_APP_PRIVATE_KEY --repo ${R}`]: ok(),
      [`secret set CLAUDE_CODE_OAUTH_TOKEN --repo ${R}`]: ok(),
    });
  /** An `ask` that answers by matching the question, and records what it was asked. */
  const fakeAsk = (answers: { id?: string; pem?: string; token?: string }) => {
    const asked: { question: string; hidden: boolean }[] = [];
    const ask = async (question: string, opts?: { hidden?: boolean }) => {
      asked.push({ question, hidden: Boolean(opts?.hidden) });
      if (question.includes("CLAUDE_CODE_OAUTH_TOKEN")) return answers.token ?? "";
      if (question.includes("AGENT_APP_PRIVATE_KEY")) return answers.pem ?? "";
      if (question.includes("AGENT_APP_CLIENT_ID")) return answers.id ?? "";
      throw new Error(`unexpected question: ${question}`);
    };
    return Object.assign(ask, { asked });
  };

  it("sets every missing item, with values on stdin and the token asked hidden", async () => {
    const gh = setAll();
    const ask = fakeAsk({ id: "Iv1.abc", pem: "/keys/app.pem", token: SENTINEL });
    const read: string[] = [];
    const readFile = (path: string) => {
      read.push(path);
      return PEM;
    };
    const results = await askForMissing({ readiness: allMissing, gh, repo: orgRepo, ask, readFile });
    assert.deepEqual(results, [
      { name: "AGENT_APP_CLIENT_ID", result: "set" },
      { name: "AGENT_APP_PRIVATE_KEY", result: "set" },
      { name: "CLAUDE_CODE_OAUTH_TOKEN", result: "set" },
    ]);
    assert.deepEqual(read, ["/keys/app.pem"]);
    assert.deepEqual(gh.calls.map((call) => [call.args.slice(0, 3).join(" "), call.input]), [
      ["variable set AGENT_APP_CLIENT_ID", "Iv1.abc"],
      ["secret set AGENT_APP_PRIVATE_KEY", PEM],
      ["secret set CLAUDE_CODE_OAUTH_TOKEN", SENTINEL],
    ]);
    assert.deepEqual(
      ask.asked.map((a) => a.hidden),
      [false, false, true],
    );
    assertNoSentinel(gh.calls, results);
    assertRepoOnEveryCall(gh.calls, R);
  });

  it("asks only for missing items, never present or unknown ones", async () => {
    const gh = setAll();
    const ask = fakeAsk({ token: SENTINEL });
    const readiness = {
      app: "installed",
      variables: { AGENT_APP_CLIENT_ID: "present" },
      secrets: { AGENT_APP_PRIVATE_KEY: "unknown", CLAUDE_CODE_OAUTH_TOKEN: "missing" },
    } as const;
    const results = await askForMissing({ readiness, gh, repo: orgRepo, ask, readFile: () => PEM });
    assert.equal(ask.asked.length, 1);
    assert.match(ask.asked[0].question, /CLAUDE_CODE_OAUTH_TOKEN/);
    assert.deepEqual(results, [{ name: "CLAUDE_CODE_OAUTH_TOKEN", result: "set" }]);
  });

  it("skips an empty answer without calling gh", async () => {
    const gh = setAll();
    const results = await askForMissing({ readiness: allMissing, gh, repo: orgRepo, ask: fakeAsk({}), readFile: () => PEM });
    assert.deepEqual(
      results.map((r) => r.result),
      ["skipped", "skipped", "skipped"],
    );
    assert.equal(gh.calls.length, 0);
  });

  it("stops asking once input closes, and reports the rest as skipped", async () => {
    const gh = setAll();
    const asked: string[] = [];
    const ask = async (question: string) => {
      asked.push(question);
      if (question.includes("AGENT_APP_CLIENT_ID")) return "Iv1.abc";
      throw new InputClosed("input closed");
    };
    const results = await askForMissing({ readiness: allMissing, gh, repo: orgRepo, ask });
    assert.deepEqual(results, [
      { name: "AGENT_APP_CLIENT_ID", result: "set" },
      { name: "AGENT_APP_PRIVATE_KEY", result: "skipped", reason: "input closed" },
      { name: "CLAUDE_CODE_OAUTH_TOKEN", result: "skipped", reason: "input closed" },
    ]);
    assert.equal(asked.length, 2);
    assert.deepEqual(gh.calls.map((call) => call.args.slice(0, 3).join(" ")), ["variable set AGENT_APP_CLIENT_ID"]);
  });

  it("refuses a file that is not a private key, without echoing its contents", async () => {
    const gh = setAll();
    const readiness = { ...allMissing, variables: { AGENT_APP_CLIENT_ID: "present" } } as const;
    const results = await askForMissing({
      readiness,
      gh,
      repo: orgRepo,
      ask: fakeAsk({ pem: "/keys/notes.txt" }),
      readFile: () => `just some notes ${SENTINEL}`,
    });
    assert.equal(results[0].name, "AGENT_APP_PRIVATE_KEY");
    assert.equal(results[0].result, "failed");
    assert.match(results[0].reason ?? "", /notes\.txt/);
    assert.equal(gh.calls.length, 0);
    assertNoSentinel(gh.calls, results);
  });

  it("reports a file that can't be read as failed", async () => {
    const gh = setAll();
    const readiness = { ...allMissing, variables: { AGENT_APP_CLIENT_ID: "present" } } as const;
    const results = await askForMissing({
      readiness,
      gh,
      repo: orgRepo,
      ask: fakeAsk({ pem: "/keys" }),
      readFile: () => {
        throw new Error("/keys is not a regular file");
      },
    });
    assert.equal(results[0].result, "failed");
    assert.match(results[0].reason ?? "", /not a regular file/);
    assert.equal(gh.calls.length, 0);
  });
});

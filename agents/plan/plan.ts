import * as fs from "node:fs";
import * as path from "node:path";
import * as sandcastle from "@ai-hero/sandcastle";
import { noSandbox } from "@ai-hero/sandcastle/sandboxes/no-sandbox";
import {
  agent,
  asArray,
  asRecord,
  asString,
  fail,
  ISSUE_CONTEXT_FILE,
  readContextFile,
  required,
  standardSchema,
  writeJson,
  writeText,
} from "../shared/common";
import { loadAgentsConfig, projectDocs } from "../shared/agents-config";
import { resolvePrompt } from "../shared/prompts";
import { runWithExtraction } from "../shared/run-with-extraction";

/** One open question the agent settled from the docs; publish.ts ticks the matching checkbox. */
interface AnsweredQuestion {
  readonly question: string;
  readonly answer: string;
}

interface PlanOutput {
  readonly comment: string;
  readonly answeredQuestions: readonly AnsweredQuestion[];
}

const planOutputSchema = standardSchema<PlanOutput>((value) => {
  const record = asRecord(value, "plan output");
  return {
    comment: asString(record.comment, "comment"),
    answeredQuestions: asArray(
      record.answeredQuestions ?? [],
      "answeredQuestions",
    ).map((entry, index) => {
      const answered = asRecord(entry, `answeredQuestions[${index}]`);
      return {
        question: asString(answered.question, `answeredQuestions[${index}].question`),
        answer: asString(answered.answer, `answeredQuestions[${index}].answer`),
      };
    }),
  };
});

const ISSUE_NUMBER = required("ISSUE_NUMBER");
const ISSUE_TITLE = required("ISSUE_TITLE");

try {
  const issueContext =
    readContextFile(ISSUE_CONTEXT_FILE).trim() ||
    `Issue #${ISSUE_NUMBER}: ${ISSUE_TITLE}`;

  const result = await runWithExtraction({
    name: `plan-#${ISSUE_NUMBER}`,
    agent: agent(),
    sandbox: noSandbox(),
    logging: { type: "stdout" },
    promptFile: resolvePrompt("plan", { required: ["ISSUE_CONTEXT_PATH"] }),
    promptArgs: {
      ISSUE_NUMBER,
      ISSUE_TITLE,
      // The issue context goes to a file so a big body can't overflow opencode's argv limit.
      ISSUE_CONTEXT_PATH: writeText("issue_context_prompt.txt", issueContext),
      // ponytail: deprecated inline alias, kept one release for old-name overrides (issue #30).
      ISSUE_CONTEXT: issueContext,
      PROJECT_DOCS: projectDocs(loadAgentsConfig()),
    },
    output: sandcastle.Output.object({
      tag: "output",
      schema: planOutputSchema,
    }),
    extractionPrompt: fs.readFileSync(
      path.join(import.meta.dirname, "extraction.md"),
      "utf8",
    ),
  });

  writeText("comment.md", result.output.comment);
  writeJson("answered_questions.json", result.output.answeredQuestions);

  console.log(
    `Exploration comment written for issue #${ISSUE_NUMBER}; ` +
      `${result.output.answeredQuestions.length} open question(s) answered.`,
  );
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

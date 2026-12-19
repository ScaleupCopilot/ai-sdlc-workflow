import * as fs from "node:fs";
import * as path from "node:path";
import * as sandcastle from "@ai-hero/sandcastle";
import { noSandbox } from "@ai-hero/sandcastle/sandboxes/no-sandbox";
import {
  asArray,
  asRecord,
  asString,
  claudeAgent,
  fail,
  failureFile,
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

interface ExploreOutput {
  readonly comment: string;
  readonly answeredQuestions: readonly AnsweredQuestion[];
}

const exploreOutputSchema = standardSchema<ExploreOutput>((value) => {
  const record = asRecord(value, "explore output");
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
    name: `explore-#${ISSUE_NUMBER}`,
    agent: claudeAgent(),
    sandbox: noSandbox(),
    logging: { type: "stdout" },
    promptFile: resolvePrompt("explore", { required: ["ISSUE_CONTEXT"] }),
    promptArgs: {
      ISSUE_NUMBER,
      ISSUE_TITLE,
      ISSUE_CONTEXT: issueContext,
      PROJECT_DOCS: projectDocs(loadAgentsConfig()),
      FAILURE_FILE: failureFile(),
    },
    output: sandcastle.Output.object({
      tag: "output",
      schema: exploreOutputSchema,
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

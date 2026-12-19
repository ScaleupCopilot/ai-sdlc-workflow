import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  run,
  type OutputObjectDefinition,
  type RunOptions,
  type RunResult,
} from "@ai-hero/sandcastle";
import { parseTaggedJson } from "./agent-json";
import { writeText } from "./common";
import { assertSkillsLoaded, clearSkillUnavailable } from "./required-skills";

export interface RunWithExtractionOptions<T> extends Omit<
  RunOptions,
  "output"
> {
  readonly output: OutputObjectDefinition<T>;
  readonly extractionPrompt: string;
  /**
   * Extra attempts after the first if extraction or validation fails. Forwarded
   * to `Output`'s built-in `maxRetries`, which resumes the extraction session
   * and feeds back the error so the agent can re-emit a corrected tag.
   * Default: `2` (three attempts total).
   *
   * Only used on the resumable (two-run) path. A non-resumable harness takes
   * the single-run path, which cannot resume and so cannot retry.
   */
  readonly maxRetries?: number;
}

/** The `run` dependency, injectable so tests can assert the run shape. */
interface RunWithExtractionDeps {
  readonly run?: typeof run;
}

/** The raw transcript is saved here when the single-run extraction can't be parsed. */
const RAW_EXTRACTION_FILE = "extraction_raw.txt";

export async function runWithExtraction<T>(
  options: RunWithExtractionOptions<T>,
  deps: RunWithExtractionDeps = {},
): Promise<RunResult & { output: T }> {
  const {
    output,
    extractionPrompt,
    maxRetries = 2,
    ...produceOptions
  } = options;
  const runFn = deps.run ?? run;
  // A report left by an earlier run must not fail this one.
  clearSkillUnavailable();

  // Extraction resumes the produce session. Sandcastle's resume needs
  // `sessionStorage`, and a sandboxed session reaches the host only when
  // `captureSessions` is also true. A harness that can do neither takes the
  // single-run path below instead.
  const { agent } = options;
  const resumable = Boolean(agent.sessionStorage) && agent.captureSessions;

  if (!resumable) {
    return runSingle(runFn, produceOptions, output, extractionPrompt);
  }

  const produce = await runFn(produceOptions);
  // A required skill that would not load fails the run before extraction.
  assertSkillsLoaded();
  const sessionId = produce.iterations.at(-1)?.sessionId;

  if (!sessionId) {
    throw new Error(
      "Cannot extract structured output because the produce run had no session id.",
    );
  }

  const { promptArgs: _promptArgs, ...extractionOptions } = produceOptions;
  const extraction = await runFn({
    ...extractionOptions,
    name: produceOptions.name ? `${produceOptions.name} (extract)` : undefined,
    promptFile: undefined,
    prompt: extractionPrompt,
    resumeSession: sessionId,
    output: { ...output, maxRetries },
  });

  return { ...produce, output: extraction.output as T };
}

/**
 * The single-run path for harnesses that cannot resume. One run whose prompt is
 * the produce prompt followed by the central extraction instructions; the
 * tagged block is parsed out of the transcript with a repairing parser and
 * validated against the same schema. No resumed retries happen here.
 */
async function runSingle<T>(
  runFn: typeof run,
  produceOptions: Omit<RunOptions, "output">,
  output: OutputObjectDefinition<T>,
  extractionPrompt: string,
): Promise<RunResult & { output: T }> {
  // Stop the run as soon as the output block closes, so the block is captured
  // whole even if prompt.md emits its own completion signal earlier.
  const completionSignal = `</${output.tag}>`;

  let result: RunResult;
  if (produceOptions.promptFile) {
    // Sandcastle rejects promptArgs with an inline prompt, so keep a promptFile:
    // append the extraction instructions to the resolved prompt in a temp file
    // and forward promptArgs so {{KEY}} substitution runs exactly as on the
    // two-run path. extraction.md carries no {{KEY}} placeholders.
    const base = fs.readFileSync(produceOptions.promptFile, "utf8");
    const tmpFile = path.join(
      os.tmpdir(),
      `run-with-extraction-${process.pid}-${Date.now()}.md`,
    );
    fs.writeFileSync(tmpFile, `${base}\n\n${extractionPrompt}`);
    try {
      result = await runFn({
        ...produceOptions,
        promptFile: tmpFile,
        completionSignal,
      });
    } finally {
      fs.rmSync(tmpFile, { force: true });
    }
  } else {
    // Inline prompts cannot carry promptArgs: sandcastle only substitutes
    // {{KEY}} placeholders for a promptFile, and this branch has none to pass
    // them through. Fail loudly rather than silently dropping them, matching
    // sandcastle's own rejection of the inline + promptArgs combination.
    const { promptArgs, ...rest } = produceOptions;
    if (promptArgs) {
      throw new Error(
        "runWithExtraction cannot combine an inline prompt with promptArgs on the single-run path; pass a promptFile so {{KEY}} substitution runs.",
      );
    }
    result = await runFn({
      ...rest,
      prompt: `${produceOptions.prompt ?? ""}\n\n${extractionPrompt}`,
      completionSignal,
    });
  }

  // A required skill that would not load fails the run before parsing.
  assertSkillsLoaded();

  try {
    const parsed = parseTaggedJson(result.stdout, output.tag);
    const validation = await output.schema["~standard"].validate(parsed);
    if (validation.issues) {
      throw new Error(
        `Structured output failed schema validation: ${validation.issues
          .map((issue) => issue.message)
          .join("; ")}`,
      );
    }
    return { ...result, output: validation.value };
  } catch (error) {
    writeText(RAW_EXTRACTION_FILE, result.stdout);
    throw error instanceof Error ? error : new Error(String(error));
  }
}

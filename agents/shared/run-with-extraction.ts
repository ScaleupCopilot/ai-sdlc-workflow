import {
  run,
  type OutputObjectDefinition,
  type RunOptions,
  type RunResult,
} from "@ai-hero/sandcastle";
import { throwIfAgentStopped } from "./common";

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
   */
  readonly maxRetries?: number;
}

/** Builds runWithExtraction on a given run function, so tests can stand in for sandcastle. */
export const makeRunWithExtraction = (runAgent: typeof run) =>
  async function runWithExtraction<T>(
    options: RunWithExtractionOptions<T>,
  ): Promise<RunResult & { output: T }> {
    const {
      output,
      extractionPrompt,
      maxRetries = 2,
      ...produceOptions
    } = options;
    const produce = await runAgent(produceOptions);

    // An agent that wrote the failure file stopped on purpose. Extracting would turn its
    // refusal into output the workflow publishes, so fail here instead.
    throwIfAgentStopped();

    const sessionId = produce.iterations.at(-1)?.sessionId;

    if (!sessionId) {
      throw new Error(
        "Cannot extract structured output because the produce run had no session id.",
      );
    }

    const { promptArgs: _promptArgs, ...extractionOptions } = produceOptions;
    const extraction = await runAgent({
      ...extractionOptions,
      name: produceOptions.name ? `${produceOptions.name} (extract)` : undefined,
      promptFile: undefined,
      prompt: extractionPrompt,
      resumeSession: sessionId,
      output: { ...output, maxRetries },
    });

    return { ...produce, output: extraction.output };
  };

export const runWithExtraction = makeRunWithExtraction(run);

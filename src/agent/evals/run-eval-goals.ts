import { ConfigError } from '../../config.ts';
import { runGoalComparison } from './compare-goal-mapping.ts';
import { createEvalLlm, type EvalLlm } from './create-eval-llm.ts';
import { HOLDOUT_ARGUMENT, selectGoalCases } from './select-goal-cases.ts';

export interface EvalGoalsResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

const UNKNOWN_ARGUMENT_EXIT_CODE = 2;
const USAGE = `Usage: node --env-file-if-exists=.env scripts/eval-goals.ts [${HOLDOUT_ARGUMENT}]`;

// `scripts/eval-goals.ts` writes this result and nothing else, so everything the script decides is
// here, where a test can reach it with a fault fetch. It is a report and not a gate: the exit code
// is 1 only when it cannot make a call (no key, or a setting in .env that loadConfig refuses), and
// 2 when the argument is not one it knows, whatever the table shows.
export async function runEvalGoals(
  environment: NodeJS.ProcessEnv,
  fetchImplementation?: typeof globalThis.fetch,
  goalSetArgument?: string,
): Promise<EvalGoalsResult> {
  // Before the key is looked at, so a typo costs no call and does not read as a missing key.
  const cases = selectGoalCases(goalSetArgument);
  if (cases === null) {
    return {
      exitCode: UNKNOWN_ARGUMENT_EXIT_CODE,
      stdout: '',
      stderr: `Unknown argument ${JSON.stringify(goalSetArgument)}. ${USAGE}\n`,
    };
  }

  const evalLlm = createEvalLlmOrFailure(environment, fetchImplementation);
  if ('exitCode' in evalLlm) {
    return evalLlm;
  }

  const report = await runGoalComparison(cases, evalLlm);
  return { exitCode: 0, stdout: `${report}\n`, stderr: '' };
}

// loadConfig checks every setting of the service, including ones the eval never uses (PORT,
// LOG_LEVEL), so a typo there must end as a message and not as a stack trace.
function createEvalLlmOrFailure(
  environment: NodeJS.ProcessEnv,
  fetchImplementation: typeof globalThis.fetch | undefined,
): EvalLlm | EvalGoalsResult {
  try {
    const evalLlm = createEvalLlm(environment, fetchImplementation);
    if (evalLlm !== null) return evalLlm;
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    return { exitCode: 1, stdout: '', stderr: `${error.message}\n` };
  }
  return {
    exitCode: 1,
    stdout: '',
    stderr: 'ANTHROPIC_API_KEY is not set: the comparison calls the real API and needs a key.\n',
  };
}

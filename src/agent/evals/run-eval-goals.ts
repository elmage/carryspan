import { ConfigError } from '../../config.ts';
import { runGoalComparison } from './compare-goal-mapping.ts';
import { createEvalLlm, type EvalLlm } from './create-eval-llm.ts';
import { GOAL_COMPARISON_CASES } from './goal-comparison-cases.ts';

export interface EvalGoalsResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

// `scripts/eval-goals.ts` writes this result and nothing else, so everything the script decides is
// here, where a test can reach it with a fault fetch. It is a report and not a gate: the exit code
// is 1 only when it cannot make a call (no key, or a setting in .env that loadConfig refuses),
// whatever the table shows.
export async function runEvalGoals(
  environment: NodeJS.ProcessEnv,
  fetchImplementation?: typeof globalThis.fetch,
): Promise<EvalGoalsResult> {
  const evalLlm = createEvalLlmOrFailure(environment, fetchImplementation);
  if ('exitCode' in evalLlm) {
    return evalLlm;
  }

  const report = await runGoalComparison(GOAL_COMPARISON_CASES, evalLlm);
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

import { loadConfig } from '../../config.ts';
import { loadGoalTemplates } from '../../load-goal-templates.ts';
import { loadSkillGraph } from '../../load-skill-graph.ts';
import { createAnthropicLlm } from '../anthropic-llm.ts';
import { GOAL_MAPPING_EVAL_CASES } from './goal-mapping-cases.ts';
import {
  countKeywordMatches,
  evaluateCase,
  formatEvalReport,
  summarizeScores,
} from './score-goal-mapping-eval.ts';

// `pnpm eval`: runs the goal mapping cases against the real API, so it needs a key and costs a few
// cents. A person runs it, no test does (the test of this file runs it without a key).
async function main(): Promise<number> {
  const { agent } = loadConfig(process.env);
  if (agent === null) {
    process.stderr.write(
      'ANTHROPIC_API_KEY is not set: the evals call the real API and need a key.\n',
    );
    return 1;
  }

  const skillGraph = loadSkillGraph();
  const templates = loadGoalTemplates(skillGraph);
  const llm = createAnthropicLlm({ settings: agent, templates, skillGraph });

  // The port, not mapGoal: a fallback to the keywords would hide exactly what the evals look for.
  const scores = await Promise.all(
    GOAL_MAPPING_EVAL_CASES.map((evalCase) => evaluateCase(llm, evalCase)),
  );
  const summary = summarizeScores(scores);
  const keywordMatches = countKeywordMatches(GOAL_MAPPING_EVAL_CASES, templates);
  process.stdout.write(`${formatEvalReport(scores, summary, keywordMatches)}\n`);
  return summary.passed === summary.total ? 0 : 1;
}

process.exitCode = await main();

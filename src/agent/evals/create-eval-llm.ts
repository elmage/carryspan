import { loadConfig } from '../../config.ts';
import type { GoalTemplate } from '../../domain/goal-templates-file.ts';
import { loadGoalTemplates } from '../../load-goal-templates.ts';
import { loadSkillGraph } from '../../load-skill-graph.ts';
import { createAnthropicLlm } from '../anthropic-llm.ts';
import type { LlmPort } from '../llm-port.ts';

export interface EvalLlm {
  readonly llm: LlmPort;
  readonly templates: readonly GoalTemplate[];
}

// Both eval scripts call the real API, so without a key there is nothing to build: the caller
// reports it in its own words. The fetch parameter exists so a test never reaches the network.
export function createEvalLlm(
  environment: NodeJS.ProcessEnv,
  fetchImplementation?: typeof globalThis.fetch,
): EvalLlm | null {
  const { agent } = loadConfig(environment);
  if (agent === null) {
    return null;
  }

  const skillGraph = loadSkillGraph();
  const templates = loadGoalTemplates(skillGraph);
  const llm = createAnthropicLlm({
    settings: agent,
    templates,
    skillGraph,
    fetch: fetchImplementation,
  });
  return { llm, templates };
}

import type { GoalTemplate } from '../domain/goal-templates-file.ts';
import type { SkillProfile } from '../domain/skill-profile.ts';
import { type GoalMapping, mapGoalByTemplate } from '../domain/template-goal-mapping.ts';
import type { LlmGoalMapping, LlmPort, LlmResult } from './llm-port.ts';

const FALLBACK_MESSAGE = 'goal mapped by keywords after the agent failed';

export type GoalMappingSource = 'agent' | 'keywords';

// The mapping of the keyword matcher plus where it came from, so what the user is shown can say
// whether it is the agent's answer or the baseline.
export interface GoalMappingAnswer extends GoalMapping {
  // null when the keyword matcher answered: it gives no reason.
  readonly rationale: string | null;
  readonly source: GoalMappingSource;
}

// The two levels of one request log that map-goal writes: a Fastify request logger fits it.
export interface AgentLog {
  info(fields: object, message: string): void;
  warn(fields: object, message: string): void;
}

export interface GoalMappingDependencies {
  // null when the agent is off.
  readonly llm: LlmPort | null;
  readonly templates: readonly GoalTemplate[];
}

// The agent's answer when it gave a valid one, the keyword matcher's otherwise. It never throws
// because of the LLM: a failure and a port that throws both end in the matcher (docs/agent.md
// section 4).
export async function mapGoal(
  goal: SkillProfile['goal'],
  { llm, templates }: GoalMappingDependencies,
  log: AgentLog,
): Promise<GoalMappingAnswer> {
  const mapping = llm === null ? null : await askAgent(llm, goal.text, log);
  if (mapping === null) {
    return { ...mapGoalByTemplate(goal, templates), rationale: null, source: 'keywords' };
  }
  // The port's targets are readonly and GoalMapping's, inferred from a Zod schema, are mutable, so
  // the answer takes a copy.
  return { ...mapping, targets: [...mapping.targets], source: 'agent' };
}

// Writes the one log line of the call. The goal text is not in it: only the facts of the call.
async function askAgent(
  llm: LlmPort,
  goalText: string,
  log: AgentLog,
): Promise<LlmGoalMapping | null> {
  let result: LlmResult;
  try {
    result = await llm.mapGoal(goalText);
  } catch (error: unknown) {
    log.warn({ outcome: 'unexpected', err: error }, FALLBACK_MESSAGE);
    return null;
  }
  if (result.ok) {
    log.info({ ...result.call, outcome: 'success' }, 'goal mapped by the agent');
    return result.mapping;
  }
  log.warn({ ...result.call, outcome: result.failure }, FALLBACK_MESSAGE);
  return null;
}

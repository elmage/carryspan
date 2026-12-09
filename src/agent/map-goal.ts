import type { AgentFault } from '../domain/agent-faults.ts';
import type { FallbackReason } from '../domain/fallback-reasons.ts';
import type { GoalTemplate } from '../domain/goal-templates-file.ts';
import type { SkillProfile } from '../domain/skill-profile.ts';
import { type GoalMapping, mapGoalByTemplate } from '../domain/template-goal-mapping.ts';
import type { CircuitBreaker } from './circuit-breaker.ts';
import { FAILURE_POLICY, type FailureOutcome } from './failure-policy.ts';
import type { LlmCall, LlmGoalMapping, LlmPort, LlmResult } from './llm-port.ts';

const FALLBACK_MESSAGE = 'goal mapped by keywords after the agent failed';
const PAUSED_MESSAGE = 'goal mapped by keywords while the agent is paused';

// The mapping plus where it came from, so what the user is shown can say whether it is the agent's
// answer or the baseline, and why the baseline answered.
export type GoalMappingAnswer =
  | (GoalMapping & { readonly rationale: string; readonly source: 'agent' })
  | (GoalMapping & {
      // The keyword matcher gives no reason.
      readonly rationale: null;
      readonly source: 'fallback';
      readonly fallbackReason: FallbackReason;
    });

// How the request ended, as the log line names it (docs/agent.md section 5).
export type LogOutcome = 'success' | 'circuit-open' | FailureOutcome;

// The fields of the one line a request writes. Only the facts of a call, and `err` for a port that
// threw: nothing from the prompt or the model's text.
interface LogFields extends Partial<LlmCall> {
  readonly outcome: LogOutcome;
  readonly err?: unknown;
  // Present on every line of a request that asked for a simulated failure, and only there.
  readonly injectedFault?: AgentFault;
}

// The two levels of one request log that map-goal writes: a Fastify request logger fits it.
export interface AgentLog {
  info(fields: LogFields, message: string): void;
  warn(fields: LogFields, message: string): void;
}

export interface GoalMappingAgent {
  readonly llm: LlmPort;
  readonly breaker: CircuitBreaker;
}

export interface GoalMappingDependencies {
  // null when the agent is off.
  readonly agent: GoalMappingAgent | null;
  readonly templates: readonly GoalTemplate[];
  // False when the user asked for the keyword matcher alone. Left out means true.
  readonly isAgentRequested?: boolean;
}

type AgentVerdict =
  | { readonly ok: true; readonly mapping: LlmGoalMapping }
  | { readonly ok: false; readonly reason: FallbackReason };

const NO_KEY: AgentVerdict = { ok: false, reason: 'no_key' };
const NOT_REQUESTED: AgentVerdict = { ok: false, reason: 'not_requested' };

// The agent's answer when it gave a valid one, the keyword matcher's otherwise, with the reason. It
// never throws because of the LLM: a failure, a port that throws and an open breaker all end in the
// matcher (docs/agent.md section 4).
export async function mapGoal(
  goal: SkillProfile['goal'],
  { agent, templates, isAgentRequested = true }: GoalMappingDependencies,
  log: AgentLog,
  fault?: AgentFault,
): Promise<GoalMappingAnswer> {
  const verdict = await decideVerdict({ agent, isAgentRequested }, goal.text, log, fault);
  if (!verdict.ok) {
    return {
      ...mapGoalByTemplate(goal, templates),
      rationale: null,
      source: 'fallback',
      fallbackReason: verdict.reason,
    };
  }
  return answerOfAgent(verdict.mapping);
}

// A request that asked for the matcher alone comes first: it makes no call, touches no breaker and
// writes no line, whether or not the agent is on, and a simulated fault has nothing to replace.
function decideVerdict(
  { agent, isAgentRequested }: { agent: GoalMappingAgent | null; isAgentRequested: boolean },
  goalText: string,
  log: AgentLog,
  fault: AgentFault | undefined,
): Promise<AgentVerdict> | AgentVerdict {
  if (!isAgentRequested) return NOT_REQUESTED;
  return agent === null ? NO_KEY : askAgent(agent, goalText, log, fault);
}

// Copies the validated fields by name, so nothing else a port returns can reach the response.
function answerOfAgent({ templateId, rationale, targets }: LlmGoalMapping): GoalMappingAnswer {
  return {
    templateId,
    rationale,
    targets: targets.map(({ skillId, level }) => ({ skillId, level })),
    source: 'agent',
  };
}

// Writes the one log line of the request. The goal text is not in it: only the facts of the call.
// A requested fault is named in every line, so a log reader never takes a simulated failure for a
// real one. The breaker is the real one, shared with every request: an open breaker makes no call,
// fault or not.
async function askAgent(
  { llm, breaker }: GoalMappingAgent,
  goalText: string,
  log: AgentLog,
  fault: AgentFault | undefined,
): Promise<AgentVerdict> {
  const faultLogFields = fault === undefined ? {} : { injectedFault: fault };
  if (breaker.isOpen()) {
    log.info({ outcome: 'circuit-open', ...faultLogFields }, PAUSED_MESSAGE);
    return { ok: false, reason: 'circuit_open' };
  }
  let result: LlmResult;
  try {
    result = await llm.mapGoal(goalText, fault);
  } catch (error: unknown) {
    log.warn({ outcome: 'unexpected', err: error, ...faultLogFields }, FALLBACK_MESSAGE);
    recordOutcome('unexpected', breaker);
    return { ok: false, reason: FAILURE_POLICY.unexpected.reason };
  }
  if (result.ok) {
    breaker.recordSuccess();
    log.info({ ...result.call, outcome: 'success', ...faultLogFields }, 'goal mapped by the agent');
    return { ok: true, mapping: result.mapping };
  }
  log.warn({ ...result.call, outcome: result.failure, ...faultLogFields }, FALLBACK_MESSAGE);
  recordOutcome(result.failure, breaker);
  return { ok: false, reason: FAILURE_POLICY[result.failure].reason };
}

// Tells the breaker what the failure says about the API: a failure of the API or the network
// counts, a reply that arrived (even a refused or a rejected one) shows that the API is up.
function recordOutcome(outcome: FailureOutcome, breaker: CircuitBreaker): void {
  if (FAILURE_POLICY[outcome].tripsBreaker) {
    breaker.recordFailure();
  } else {
    breaker.recordSuccess();
  }
}

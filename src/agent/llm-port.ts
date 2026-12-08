import type { AgentFault } from '../domain/agent-faults.ts';
import type { Level } from '../domain/levels.ts';
import type { SkillId } from '../domain/skill.ts';

// One code per failure mode in docs/agent.md section 4. The list is a value so a test can walk
// every code and prove each one falls back.
export const LLM_FAILURES = [
  'timeout',
  'connection',
  'rate-limited',
  'overloaded',
  'server-error',
  'auth',
  'bad-request',
  'refusal',
  'max-tokens',
  'invalid-reply',
  'unknown-template',
  'unknown-skill',
] as const;

export type LlmFailure = (typeof LLM_FAILURES)[number];

export interface LlmGoalMapping {
  // null when the model finds that no template fits, like the keyword matcher.
  readonly templateId: string | null;
  readonly rationale: string;
  readonly targets: readonly { readonly skillId: SkillId; readonly level: Level }[];
}

// What the log line of one call needs (docs/agent.md section 5). Never holds prompt text. The
// model, the attempts and the latency are always known; the rest is null when no response came
// back. The latency covers every attempt, and the request id is the last attempt's.
export interface LlmCall {
  readonly requestId: string | null;
  readonly model: string;
  readonly attempts: number;
  readonly latencyMilliseconds: number;
  readonly inputTokens: number | null;
  readonly outputTokens: number | null;
  readonly stopReason: string | null;
}

// A failure is a value, not a throw, so a caller cannot forget the fallback: the type makes it
// handle both cases.
export type LlmVerdict =
  | { readonly ok: true; readonly mapping: LlmGoalMapping }
  | { readonly ok: false; readonly failure: LlmFailure };

// The verdict and the facts of the call that gave it, which the log line needs either way.
export type LlmResult = LlmVerdict & { readonly call: LlmCall };

// The only way the rest of the service reaches a model. src/agent/anthropic-llm.ts is the one
// implementation that imports the SDK; tests use a fake.
export interface LlmPort {
  // With a fault, the implementation simulates that failure instead of calling the model
  // (docs/agent.md section 8). The caller passes one only when the service allows faults.
  mapGoal(goalText: string, fault?: AgentFault): Promise<LlmResult>;
}

import type { FallbackReason } from '../../../src/domain/fallback-reasons.ts';
import type { GoalMappingResult } from './api.ts';

export interface GoalMappingView {
  // The word on the badge. Shown as text, so it never depends on colour alone.
  readonly badge: 'agent' | 'fallback';
  // Why the keywords answered, in plain words; null when the agent answered.
  readonly reasonText: string | null;
  // The agent's one sentence; null for the keyword answer, which gives no reason for its choice.
  readonly rationale: string | null;
  readonly hasTargets: boolean;
}

// Typed by reason, so a reason the API adds fails typecheck here instead of showing a code.
// docs/agent.md section 4 says what each one means.
const REASON_TEXT = {
  no_key: 'No API key is set, so the agent is off. Keywords chose these targets.',
  timeout: 'The agent took too long to answer, so keywords chose these targets.',
  malformed: 'The agent’s reply was cut off or broke the format, so keywords chose these targets.',
  refusal: 'The model declined to answer, so keywords chose these targets.',
  unknown_id:
    'The agent named a template or skill that does not exist, so keywords chose these targets.',
  unavailable: 'The agent could not be reached, so keywords chose these targets.',
  circuit_open:
    'The agent is paused for a while after repeated failures, so keywords chose these targets.',
  not_requested: 'You switched the agent off, so keywords chose these targets.',
} as const satisfies Record<FallbackReason, string>;

export function describeFallbackReason(reason: FallbackReason): string {
  return REASON_TEXT[reason];
}

export function describeGoalMapping(answer: GoalMappingResult): GoalMappingView {
  const hasTargets = answer.targets.length > 0;
  return answer.source === 'agent'
    ? { badge: 'agent', reasonText: null, rationale: answer.rationale, hasTargets }
    : {
        badge: 'fallback',
        reasonText: describeFallbackReason(answer.fallbackReason),
        rationale: null,
        hasTargets,
      };
}

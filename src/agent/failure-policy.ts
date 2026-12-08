import type { FallbackReason } from '../domain/fallback-reasons.ts';
import type { LlmFailure } from './llm-port.ts';

// A failure the adapter returns, or a port that threw instead of returning one.
export type FailureOutcome = LlmFailure | 'unexpected';

export interface FailurePolicy {
  // What the response says. Coarser than the outcome, which only the log line carries.
  readonly reason: FallbackReason;
  // Whether the adapter tries once more: a dropped connection or a 5xx may pass a second time; a
  // timeout, a 4xx and a rejected reply would come back the same.
  readonly isRetryable: boolean;
  // Whether it counts toward the circuit breaker. A reply that arrived shows that the API is up,
  // and any user could make the model refuse, so it resets the count instead.
  readonly tripsBreaker: boolean;
}

const UNAVAILABLE_RETRYABLE: FailurePolicy = {
  reason: 'unavailable',
  isRetryable: true,
  tripsBreaker: true,
};
const UNAVAILABLE: FailurePolicy = {
  reason: 'unavailable',
  isRetryable: false,
  tripsBreaker: true,
};

function replyFailure(reason: FallbackReason): FailurePolicy {
  return { reason, isRetryable: false, tripsBreaker: false };
}

// The policy table of docs/agent.md section 4. The type makes it name every outcome.
export const FAILURE_POLICY: Readonly<Record<FailureOutcome, FailurePolicy>> = {
  timeout: { reason: 'timeout', isRetryable: false, tripsBreaker: true },
  connection: UNAVAILABLE_RETRYABLE,
  'rate-limited': UNAVAILABLE,
  overloaded: UNAVAILABLE_RETRYABLE,
  'server-error': UNAVAILABLE_RETRYABLE,
  auth: UNAVAILABLE,
  'bad-request': UNAVAILABLE,
  refusal: replyFailure('refusal'),
  'max-tokens': replyFailure('malformed'),
  'invalid-reply': replyFailure('malformed'),
  'unknown-template': replyFailure('unknown_id'),
  'unknown-skill': replyFailure('unknown_id'),
  unexpected: UNAVAILABLE,
};

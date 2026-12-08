import { describe, expect, it } from 'vitest';

import { FAILURE_POLICY, type FailureOutcome } from '../../src/agent/failure-policy.ts';
import type { FallbackReason } from '../../src/domain/fallback-reasons.ts';

// The table of docs/agent.md section 4, written out again so that a change to the code or to the
// spec alone fails here.
const EXPECTED_REASONS: readonly (readonly [FailureOutcome, FallbackReason])[] = [
  ['timeout', 'timeout'],
  ['connection', 'unavailable'],
  ['rate-limited', 'unavailable'],
  ['overloaded', 'unavailable'],
  ['server-error', 'unavailable'],
  ['auth', 'unavailable'],
  ['bad-request', 'unavailable'],
  ['refusal', 'refusal'],
  ['max-tokens', 'malformed'],
  ['invalid-reply', 'malformed'],
  ['unknown-template', 'unknown_id'],
  ['unknown-skill', 'unknown_id'],
  ['unexpected', 'unavailable'],
];

function outcomesWhere(isSelected: (policy: (typeof FAILURE_POLICY)[FailureOutcome]) => boolean) {
  return Object.entries(FAILURE_POLICY)
    .filter(([, policy]) => isSelected(policy))
    .map(([outcome]) => outcome)
    .toSorted();
}

describe('FAILURE_POLICY', () => {
  it.each(EXPECTED_REASONS)('answers %s with the fallback reason %s', (outcome, reason) => {
    expect(FAILURE_POLICY[outcome].reason).toBe(reason);
  });

  it('retries only a dropped connection and a 5xx, never a timeout, a 4xx or a reply', () => {
    expect(outcomesWhere(({ isRetryable }) => isRetryable)).toEqual([
      'connection',
      'overloaded',
      'server-error',
    ]);
  });

  it('counts every failure toward the breaker except a reply that arrived', () => {
    expect(outcomesWhere(({ tripsBreaker }) => !tripsBreaker)).toEqual([
      'invalid-reply',
      'max-tokens',
      'refusal',
      'unknown-skill',
      'unknown-template',
    ]);
  });
});

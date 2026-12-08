import type { AgentSettings } from '../config.ts';

export type CircuitBreakerSettings = Pick<
  AgentSettings,
  'circuitFailureThreshold' | 'circuitOpenMilliseconds'
>;

// Skips the LLM after a run of failures (docs/agent.md section 4). In memory, one per process.
export interface CircuitBreaker {
  isOpen(): boolean;
  recordSuccess(): void;
  recordFailure(): void;
}

interface BreakerState {
  readonly consecutiveFailures: number;
  // When the breaker opened, in milliseconds on the breaker's clock; null below the threshold.
  readonly openedAt: number | null;
}

const CLOSED: BreakerState = { consecutiveFailures: 0, openedAt: null };

// The count is not reset when the pause ends, so the first failure after it opens the breaker again
// at once, without a new run of failures. A failure that arrives while the breaker is open belongs
// to a request that started before it opened: it says nothing new, so the pause keeps its end.
function afterFailure(
  state: BreakerState,
  failedAt: number,
  { circuitFailureThreshold, circuitOpenMilliseconds }: CircuitBreakerSettings,
): BreakerState {
  const consecutiveFailures = state.consecutiveFailures + 1;
  if (consecutiveFailures < circuitFailureThreshold) return { consecutiveFailures, openedAt: null };
  const { openedAt } = state;
  if (openedAt !== null && failedAt - openedAt < circuitOpenMilliseconds) {
    return { consecutiveFailures, openedAt };
  }
  return { consecutiveFailures, openedAt: failedAt };
}

// `now` is a parameter so a test can move the clock without waiting. The default is monotonic: a
// pause measured on the wall clock would last until it catches up after a jump back.
export function createCircuitBreaker(
  settings: CircuitBreakerSettings,
  now: () => number = () => performance.now(),
): CircuitBreaker {
  let state = CLOSED;
  return {
    isOpen: () =>
      state.openedAt !== null && now() - state.openedAt < settings.circuitOpenMilliseconds,
    // A success closes the breaker at once, also during the pause: a call that was already in
    // flight when it opened and then succeeded shows that the API is back.
    recordSuccess: () => {
      state = CLOSED;
    },
    recordFailure: () => {
      state = afterFailure(state, now(), settings);
    },
  };
}

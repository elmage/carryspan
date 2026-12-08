import { afterEach, describe, expect, it, vi } from 'vitest';

import { type CircuitBreaker, createCircuitBreaker } from '../../src/agent/circuit-breaker.ts';
import { createManualClock } from '../support/manual-clock.ts';

const SETTINGS = { circuitFailureThreshold: 3, circuitOpenMilliseconds: 60_000 };
const THRESHOLD = SETTINGS.circuitFailureThreshold;
const PAUSE = SETTINGS.circuitOpenMilliseconds;

function createBreaker() {
  const clock = createManualClock();
  return { breaker: createCircuitBreaker(SETTINGS, clock.now), clock };
}

function failTimes(breaker: Pick<CircuitBreaker, 'recordFailure'>, times: number): void {
  for (let failure = 0; failure < times; failure += 1) breaker.recordFailure();
}

describe('createCircuitBreaker', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is closed before any failure', () => {
    const { breaker } = createBreaker();

    expect(breaker.isOpen()).toBe(false);
  });

  it('stays closed after fewer failures in a row than the threshold', () => {
    const { breaker } = createBreaker();

    failTimes(breaker, THRESHOLD - 1);

    expect(breaker.isOpen()).toBe(false);
  });

  it('opens after the threshold of failures in a row', () => {
    const { breaker } = createBreaker();

    failTimes(breaker, THRESHOLD);

    expect(breaker.isOpen()).toBe(true);
  });

  it('stays open until the pause is over, to the millisecond', () => {
    const { breaker, clock } = createBreaker();
    failTimes(breaker, THRESHOLD);

    clock.advance(PAUSE - 1);
    const isOpenJustBefore = breaker.isOpen();
    clock.advance(1);

    expect(isOpenJustBefore).toBe(true);
    expect(breaker.isOpen()).toBe(false);
  });

  // The failure of a request that started before the breaker opened arrives while it is open. It
  // says nothing new, so it must not move the end of the pause.
  it('does not extend the pause when a failure arrives while the breaker is open', () => {
    const { breaker, clock } = createBreaker();
    failTimes(breaker, THRESHOLD);
    clock.advance(PAUSE / 2);

    breaker.recordFailure();
    clock.advance(PAUSE / 2 - 1);
    const isOpenJustBefore = breaker.isOpen();
    clock.advance(1);

    expect(isOpenJustBefore).toBe(true);
    expect(breaker.isOpen()).toBe(false);
  });

  // The success of a request that started before the breaker opened arrives while it is open. The
  // API answered, so the pause is over at once.
  it('closes at once when a success arrives while the breaker is open', () => {
    const { breaker, clock } = createBreaker();
    failTimes(breaker, THRESHOLD);
    clock.advance(PAUSE / 6);

    breaker.recordSuccess();

    expect(breaker.isOpen()).toBe(false);
  });

  // The wall clock can jump back, and a pause measured on it would last until it catches up.
  it('measures the pause on the monotonic clock when it is given no clock', () => {
    const monotonicClock = vi.spyOn(performance, 'now').mockReturnValue(5_000);
    const breaker = createCircuitBreaker(SETTINGS);
    failTimes(breaker, THRESHOLD);
    const isOpenWhenOpened = breaker.isOpen();

    monotonicClock.mockReturnValue(5_000 + PAUSE);

    expect(isOpenWhenOpened).toBe(true);
    expect(breaker.isOpen()).toBe(false);
  });

  it('opens again at once when the first call after the pause fails', () => {
    const { breaker, clock } = createBreaker();
    failTimes(breaker, THRESHOLD);
    clock.advance(PAUSE);

    breaker.recordFailure();
    const isOpenAfterFailure = breaker.isOpen();
    clock.advance(PAUSE - 1);

    expect(isOpenAfterFailure).toBe(true);
    expect(breaker.isOpen()).toBe(true);
  });

  it('closes after a success once the pause is over, and needs the threshold of failures again', () => {
    const { breaker, clock } = createBreaker();
    failTimes(breaker, THRESHOLD);
    clock.advance(PAUSE);

    breaker.recordSuccess();
    failTimes(breaker, THRESHOLD - 1);
    const isOpenBelowThreshold = breaker.isOpen();
    breaker.recordFailure();

    expect(isOpenBelowThreshold).toBe(false);
    expect(breaker.isOpen()).toBe(true);
  });

  it('starts the count again after a success between failures', () => {
    const { breaker } = createBreaker();

    failTimes(breaker, THRESHOLD - 1);
    breaker.recordSuccess();
    failTimes(breaker, THRESHOLD - 1);

    expect(breaker.isOpen()).toBe(false);
  });
});

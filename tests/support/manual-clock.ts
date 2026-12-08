export interface ManualClock {
  readonly now: () => number;
  advance(milliseconds: number): void;
}

// A clock a test moves by hand, so a pause is checked to the millisecond without waiting or fake
// timers. It starts far from zero so that no time it gives can pass for "never".
export function createManualClock(): ManualClock {
  let time = 1_000_000;
  return {
    now: () => time,
    advance: (milliseconds) => {
      time += milliseconds;
    },
  };
}

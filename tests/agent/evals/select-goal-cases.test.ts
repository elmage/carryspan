import { describe, expect, it } from 'vitest';

import { GOAL_COMPARISON_CASES } from '../../../src/agent/evals/goal-comparison-cases.ts';
import { GOAL_HOLDOUT_CASES } from '../../../src/agent/evals/goal-holdout-cases.ts';
import { selectGoalCases } from '../../../src/agent/evals/select-goal-cases.ts';

describe('selectGoalCases', () => {
  it('selects the ten compared goals when there is no argument', () => {
    expect(selectGoalCases(undefined)).toBe(GOAL_COMPARISON_CASES);
  });

  it('selects the sealed holdout goals for the argument holdout', () => {
    expect(selectGoalCases('holdout')).toBe(GOAL_HOLDOUT_CASES);
  });

  it.each(['', 'Holdout', 'all', '--holdout'])(
    'answers null for the unknown argument %j, so the caller can refuse it',
    (argument) => {
      expect(selectGoalCases(argument)).toBeNull();
    },
  );
});

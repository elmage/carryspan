import { GOAL_COMPARISON_CASES, type GoalComparisonCase } from './goal-comparison-cases.ts';
import { GOAL_HOLDOUT_CASES } from './goal-holdout-cases.ts';

export const HOLDOUT_ARGUMENT = 'holdout';

// No argument selects the ten goals that every tuning round reads; `holdout` selects the sealed
// ones. Anything else is null, so a typo cannot silently run the wrong set.
export function selectGoalCases(
  argument: string | undefined,
): readonly GoalComparisonCase[] | null {
  if (argument === undefined) return GOAL_COMPARISON_CASES;
  if (argument === HOLDOUT_ARGUMENT) return GOAL_HOLDOUT_CASES;
  return null;
}

import type { GapAnalysis, GapStep } from '../../../src/domain/gap-analysis.ts';

const NOTHING_TO_LEARN = 'Nothing to learn for these targets.';

export function totalHours(steps: readonly GapStep[]): number {
  return steps.reduce((total, { hours }) => total + hours, 0);
}

const countOf = (count: number, noun: string): string =>
  `${String(count)} ${noun}${count === 1 ? '' : 's'}`;

// One line for the heading and for the live region that announces a finished run.
export function summarizeGap({ steps }: GapAnalysis): string {
  if (steps.length === 0) return NOTHING_TO_LEARN;
  return `${countOf(steps.length, 'skill')} to learn, ${countOf(totalHours(steps), 'hour')}.`;
}

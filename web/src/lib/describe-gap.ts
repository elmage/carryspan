import type { GapAnalysis, GapStep } from '../../../src/domain/gap-analysis.ts';
import { countOf } from './count-of.ts';

export const NOTHING_TO_LEARN = 'Nothing to learn for these targets.';

export function totalHours(steps: readonly GapStep[]): number {
  return steps.reduce((total, { hours }) => total + hours, 0);
}

export function describeStepOrigin(origin: GapStep['origin']): string {
  return origin === 'goal' ? 'goal' : 'prerequisite';
}

export function joinSkillNames(
  skillIds: readonly number[],
  nameOf: (skillId: number) => string,
): string {
  return skillIds.map((skillId) => nameOf(skillId)).join(', ');
}

// One line for the heading and for the live region that announces a finished run.
export function summarizeGap({ steps }: GapAnalysis): string {
  if (steps.length === 0) return NOTHING_TO_LEARN;
  return `${countOf(steps.length, 'skill')} to learn, ${countOf(totalHours(steps), 'hour')}.`;
}

import { describe, expect, it } from 'vitest';

import type { GapAnalysis, GapStep } from '../../../src/domain/gap-analysis.ts';
import {
  describeStepOrigin,
  joinSkillNames,
  summarizeGap,
  totalHours,
} from '../../../web/src/lib/describe-gap.ts';

const stepOf = (skillId: number, hours: number): GapStep => ({
  skillId,
  fromLevel: 0,
  toLevel: 2,
  hours,
  origin: 'goal',
  requiredBy: [],
});

const analysisOf = (steps: readonly GapStep[]): GapAnalysis => ({
  steps: [...steps],
  alreadyMet: [],
  warnings: [],
});

describe('totalHours', () => {
  it('adds the hours of every step', () => {
    expect(totalHours([stepOf(1, 10), stepOf(2, 32), stepOf(3, 8)])).toBe(50);
  });

  it('is 0 when there is no step', () => {
    expect(totalHours([])).toBe(0);
  });
});

describe('describeStepOrigin', () => {
  it('calls a step the goal asked for "goal"', () => {
    expect(describeStepOrigin('goal')).toBe('goal');
  });

  it('calls a step pulled in by another skill "prerequisite"', () => {
    expect(describeStepOrigin('prerequisite')).toBe('prerequisite');
  });
});

describe('joinSkillNames', () => {
  const nameOf = (skillId: number): string => `skill-${String(skillId)}`;

  it('names every skill, in the order given, separated by commas', () => {
    expect(joinSkillNames([3, 1, 2], nameOf)).toBe('skill-3, skill-1, skill-2');
  });

  it('gives a single name without a separator', () => {
    expect(joinSkillNames([7], nameOf)).toBe('skill-7');
  });

  it('is empty when there are no skills', () => {
    expect(joinSkillNames([], nameOf)).toBe('');
  });
});

describe('summarizeGap', () => {
  it('counts the skills and the hours', () => {
    expect(summarizeGap(analysisOf([stepOf(1, 10), stepOf(2, 32)]))).toBe(
      '2 skills to learn, 42 hours.',
    );
  });

  it('uses the singular for one skill and one hour', () => {
    expect(summarizeGap(analysisOf([stepOf(1, 1)]))).toBe('1 skill to learn, 1 hour.');
  });

  it('says so plainly when there is nothing to learn', () => {
    expect(summarizeGap(analysisOf([]))).toBe('Nothing to learn for these targets.');
  });
});

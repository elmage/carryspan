import { describe, expect, it } from 'vitest';

import type { PathProgress, TrackedStep } from '../../../src/domain/path-progress.ts';
import {
  describePathTotal,
  describeProgress,
  toStepRows,
} from '../../../web/src/lib/describe-path.ts';

const NAMES = new Map([
  [1319, 'RAG'],
  [75, 'Python'],
  [13, 'Docker'],
]);
const nameOf = (skillId: number): string => NAMES.get(skillId) ?? `skill ${String(skillId)}`;

function trackedStep(overrides: Partial<TrackedStep> & Pick<TrackedStep, 'skillId'>): TrackedStep {
  return {
    fromLevel: 0,
    toLevel: 3,
    hours: 40,
    origin: 'goal',
    requiredBy: [],
    position: 1,
    brief: 'A brief.',
    state: 'open',
    ...overrides,
  };
}

// The totals and the next step follow from the steps, as trackProgress computes them.
function progressOf(steps: readonly TrackedStep[], version = 1): PathProgress {
  const openSteps = steps.filter(({ state }) => state === 'open');
  return {
    version,
    steps: [...steps],
    totalHours: steps.reduce((total, { hours }) => total + hours, 0),
    warnings: [],
    nextStep: openSteps[0]?.skillId ?? null,
    remainingHours: openSteps.reduce((total, { hours }) => total + hours, 0),
  };
}

const THREE_STEPS = progressOf([
  trackedStep({ skillId: 75, position: 1, hours: 30, state: 'done' }),
  trackedStep({ skillId: 1319, position: 2, hours: 40, fromLevel: 1, toLevel: 4 }),
  trackedStep({ skillId: 13, position: 3, hours: 1, origin: 'prerequisite', requiredBy: [1319] }),
]);

describe('toStepRows', () => {
  it('names the skill, its levels and its hours, in the order of the path', () => {
    const rows = toStepRows(THREE_STEPS, nameOf);

    expect(rows.map(({ position, name }) => [position, name])).toEqual([
      [1, 'Python'],
      [2, 'RAG'],
      [3, 'Docker'],
    ]);
    expect(rows[0]).toMatchObject({ levelText: 'none → advanced', hoursText: '30 hours' });
    expect(rows[1]).toMatchObject({ levelText: 'beginner → expert', hoursText: '40 hours' });
  });

  it('says "1 hour" for a single hour', () => {
    expect(toStepRows(THREE_STEPS, nameOf)[2]?.hoursText).toBe('1 hour');
  });

  it('marks the first open step Next, the other open steps Open and a finished step Done', () => {
    const rows = toStepRows(THREE_STEPS, nameOf);

    expect(rows.map(({ state, stateText, isNext }) => [state, stateText, isNext])).toEqual([
      ['done', 'Done', false],
      ['open', 'Next', true],
      ['open', 'Open', false],
    ]);
  });

  it('says which skill a prerequisite is needed by, and nothing for a goal step', () => {
    const rows = toStepRows(THREE_STEPS, nameOf);

    expect(rows[2]?.neededBy).toBe('RAG');
    expect(rows[1]?.neededBy).toBeNull();
  });

  it('marks no step Next when every step is done', () => {
    const allDone = progressOf([trackedStep({ skillId: 75, state: 'done' })]);

    expect(toStepRows(allDone, nameOf).some(({ isNext }) => isNext)).toBe(false);
  });

  it('answers no rows for a path with no steps', () => {
    expect(toStepRows(progressOf([]), nameOf)).toEqual([]);
  });
});

describe('describePathTotal', () => {
  it('names the version, the steps and the hours planned', () => {
    expect(describePathTotal({ ...THREE_STEPS, version: 2 })).toBe('Version 2: 3 steps, 71 hours.');
  });

  it('says "1 step" for a single step', () => {
    expect(describePathTotal(progressOf([trackedStep({ skillId: 75 })]))).toBe(
      'Version 1: 1 step, 40 hours.',
    );
  });
});

describe('describeProgress', () => {
  it('says how many steps are done, the hours left and the next step', () => {
    expect(describeProgress(THREE_STEPS, nameOf)).toBe(
      '1 of 3 steps done · 41 hours left · next: RAG',
    );
  });

  it('says that every step is done, with no next step', () => {
    const allDone = progressOf([
      trackedStep({ skillId: 75, state: 'done' }),
      trackedStep({ skillId: 1319, position: 2, state: 'done' }),
    ]);

    expect(describeProgress(allDone, nameOf)).toBe('All steps are done.');
  });

  it('says there is nothing to learn for a path with no steps', () => {
    expect(describeProgress(progressOf([]), nameOf)).toBe('Nothing to learn for these targets.');
  });
});

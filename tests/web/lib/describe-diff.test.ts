import { describe, expect, it } from 'vitest';

import type { PathStep } from '../../../src/domain/learning-path.ts';
import type { PathDiff } from '../../../src/domain/path-diff.ts';
import { describeDiff } from '../../../web/src/lib/describe-diff.ts';

const NAMES = new Map([
  [1319, 'RAG'],
  [75, 'Python'],
  [13, 'Docker'],
]);
const nameOf = (skillId: number): string => NAMES.get(skillId) ?? `skill ${String(skillId)}`;

const NEW_VERSION = { previousVersion: 1, version: 2 };
const SAME_VERSION = { previousVersion: 1, version: 1 };

function pathStep(skillId: number, position = 1): PathStep {
  return {
    skillId,
    fromLevel: 0,
    toLevel: 3,
    hours: 40,
    origin: 'goal',
    requiredBy: [],
    position,
    brief: 'A brief.',
  };
}

const EMPTY_DIFF: PathDiff = {
  added: [],
  removed: [],
  completed: [],
  changed: [],
  moved: [],
  remainingHoursBefore: 40,
  remainingHoursAfter: 40,
  nextStepBefore: 1319,
  nextStepAfter: 1319,
};

describe('describeDiff', () => {
  it('names the two versions when the replan stored a new one', () => {
    expect(describeDiff(EMPTY_DIFF, NEW_VERSION, nameOf).headline).toBe(
      'Replanned: version 1 → 2.',
    );
  });

  it('says no new version was stored when the plan reads the same as the latest one', () => {
    expect(describeDiff(EMPTY_DIFF, SAME_VERSION, nameOf).headline).toBe(
      'No new version: the plan reads the same as version 1.',
    );
  });

  it('says the steps, order and hours are unchanged when nothing changed', () => {
    const view = describeDiff(EMPTY_DIFF, SAME_VERSION, nameOf);

    expect(view.lines).toEqual([]);
    expect(view.unchangedText).toBe('The steps, their order and the hours are the same.');
    expect(view.nextText).toBeNull();
  });

  it('lists the skills added and the skills completed, by name', () => {
    const diff: PathDiff = {
      ...EMPTY_DIFF,
      added: [pathStep(13), pathStep(75, 2)],
      completed: [pathStep(1319)],
    };

    const { lines, unchangedText } = describeDiff(diff, NEW_VERSION, nameOf);

    expect(lines).toEqual([
      { label: 'Added', text: 'Docker, Python' },
      { label: 'Completed', text: 'RAG' },
    ]);
    expect(unchangedText).toBeNull();
  });

  it('gives the reason of each removed step', () => {
    const diff: PathDiff = {
      ...EMPTY_DIFF,
      removed: [
        { step: pathStep(13), reason: 'excluded' },
        { step: pathStep(75, 2), reason: 'not-in-goal' },
      ],
    };

    expect(describeDiff(diff, NEW_VERSION, nameOf).lines).toEqual([
      {
        label: 'Removed',
        text: 'Docker (you excluded it); Python (no longer in the goal)',
      },
    ]);
  });

  it('gives the old and the new place of each moved step', () => {
    const diff: PathDiff = {
      ...EMPTY_DIFF,
      moved: [
        { skillId: 75, fromPosition: 2, toPosition: 4 },
        { skillId: 1319, fromPosition: 3, toPosition: 1 },
      ],
    };

    expect(describeDiff(diff, NEW_VERSION, nameOf).lines).toEqual([
      { label: 'Moved', text: 'Python: step 2 → step 4; RAG: step 3 → step 1' },
    ]);
  });

  it('gives the levels and hours before and after for a changed step', () => {
    const diff: PathDiff = {
      ...EMPTY_DIFF,
      changed: [
        {
          skillId: 1319,
          before: { fromLevel: 1, toLevel: 3, hours: 40 },
          after: { fromLevel: 2, toLevel: 3, hours: 1 },
        },
      ],
    };

    expect(describeDiff(diff, NEW_VERSION, nameOf).lines).toEqual([
      {
        label: 'Changed',
        text: 'RAG: beginner to advanced, 40 hours → intermediate to advanced, 1 hour',
      },
    ]);
  });

  it('puts the lines in the order added, removed, moved, completed, changed', () => {
    const diff: PathDiff = {
      ...EMPTY_DIFF,
      added: [pathStep(13)],
      removed: [{ step: pathStep(75), reason: 'excluded' }],
      moved: [{ skillId: 1319, fromPosition: 2, toPosition: 1 }],
      completed: [pathStep(1319)],
      changed: [
        {
          skillId: 13,
          before: { fromLevel: 0, toLevel: 2, hours: 10 },
          after: { fromLevel: 0, toLevel: 3, hours: 20 },
        },
      ],
    };

    expect(describeDiff(diff, NEW_VERSION, nameOf).lines.map(({ label }) => label)).toEqual([
      'Added',
      'Removed',
      'Moved',
      'Completed',
      'Changed',
    ]);
  });

  it('gives the remaining hours before and after', () => {
    const diff: PathDiff = { ...EMPTY_DIFF, remainingHoursBefore: 120, remainingHoursAfter: 80 };

    expect(describeDiff(diff, NEW_VERSION, nameOf).hoursText).toBe('Remaining hours: 120 → 80');
  });

  it('names the next step before and after when it changed', () => {
    const diff: PathDiff = { ...EMPTY_DIFF, nextStepBefore: 1319, nextStepAfter: 75 };

    expect(describeDiff(diff, NEW_VERSION, nameOf).nextText).toBe('Next step: RAG → Python');
  });

  it('says "none" for a next step that is gone, and for one that appears', () => {
    expect(
      describeDiff(
        { ...EMPTY_DIFF, nextStepBefore: 1319, nextStepAfter: null },
        NEW_VERSION,
        nameOf,
      ).nextText,
    ).toBe('Next step: RAG → none');
    expect(
      describeDiff({ ...EMPTY_DIFF, nextStepBefore: null, nextStepAfter: 75 }, NEW_VERSION, nameOf)
        .nextText,
    ).toBe('Next step: none → Python');
  });

  it('does not call the plan unchanged when only the hours differ', () => {
    const diff: PathDiff = { ...EMPTY_DIFF, remainingHoursAfter: 30 };

    expect(describeDiff(diff, NEW_VERSION, nameOf).unchangedText).toBeNull();
  });
});

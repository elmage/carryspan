import { describe, expect, it, vi } from 'vitest';

import type { GoalSkills } from '../../../src/domain/gap-analysis.ts';
import type { PathDiff } from '../../../src/domain/path-diff.ts';
import type { PathProgress } from '../../../src/domain/path-progress.ts';
import { ApiError } from '../../../web/src/lib/api-error.ts';
import type { PlannedPath } from '../../../web/src/lib/api.ts';
import { requestPlan, summarizeReplan } from '../../../web/src/lib/plan-request.ts';

const TARGETS = [
  { skillId: 1319, level: 3 },
  { skillId: 75, level: 2 },
] as const;

function progressAt(version: number): PathProgress {
  return {
    version,
    steps: [],
    totalHours: 0,
    warnings: [],
    nextStep: null,
    remainingHours: 0,
  };
}

const DIFF: PathDiff = {
  added: [],
  removed: [],
  completed: [],
  changed: [],
  moved: [],
  remainingHoursBefore: 10,
  remainingHoursAfter: 5,
  nextStepBefore: null,
  nextStepAfter: null,
};

describe('requestPlan', () => {
  it('sends the targets and the exclusions, ascending, for the profile, and returns the plan', async () => {
    const planned: PlannedPath = { path: progressAt(1), diff: null };
    const send = vi.fn<(profileId: number, goal: GoalSkills) => Promise<PlannedPath>>(() =>
      Promise.resolve(planned),
    );

    const outcome = await requestPlan(7, TARGETS, [13, 2], send);

    expect(send).toHaveBeenCalledExactlyOnceWith(7, {
      targets: [...TARGETS],
      excludedSkillIds: [2, 13],
    });
    expect(outcome).toEqual({ kind: 'planned', result: planned });
  });

  it('asks for a target and sends nothing when there are none', async () => {
    const send = vi.fn<(profileId: number, goal: GoalSkills) => Promise<PlannedPath>>();

    const outcome = await requestPlan(7, [], [], send);

    expect(outcome).toEqual({ kind: 'invalid', problems: ['Pick at least one target skill.'] });
    expect(send).not.toHaveBeenCalled();
  });

  it('turns an API error into the message and the problems the banner shows', async () => {
    const send = (): Promise<PlannedPath> =>
      Promise.reject(
        new ApiError('api-error', 'Invalid request', {
          status: 400,
          code: 'invalid-request',
          issues: ['targets: Too small'],
        }),
      );

    const outcome = await requestPlan(7, TARGETS, [], send);

    expect(outcome).toEqual({
      kind: 'failed',
      error: { message: 'Invalid request', issues: ['targets: Too small'] },
    });
  });

  it('turns an error that is not an API error into a message too', async () => {
    const send = (): Promise<PlannedPath> => Promise.reject(new Error('boom'));

    const outcome = await requestPlan(7, TARGETS, [], send);

    expect(outcome).toEqual({ kind: 'failed', error: { message: 'boom', issues: [] } });
  });
});

describe('summarizeReplan', () => {
  it('gives the diff with the version before and after', () => {
    const summary = summarizeReplan(progressAt(1), { path: progressAt(2), diff: DIFF });

    expect(summary).toEqual({ diff: DIFF, previousVersion: 1, version: 2 });
  });

  it('gives the same version twice when the plan read the same as the latest one', () => {
    const summary = summarizeReplan(progressAt(3), { path: progressAt(3), diff: DIFF });

    expect(summary).toEqual({ diff: DIFF, previousVersion: 3, version: 3 });
  });

  it('gives nothing for the first plan, which has no diff', () => {
    expect(summarizeReplan(null, { path: progressAt(1), diff: null })).toBeNull();
  });

  it('gives nothing when there was no path on screen to compare with', () => {
    expect(summarizeReplan(null, { path: progressAt(2), diff: DIFF })).toBeNull();
  });
});

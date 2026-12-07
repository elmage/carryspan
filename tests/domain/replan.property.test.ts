import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import type { PathDiff } from '../../src/domain/path-diff.ts';
import { type ReachedLevel, levelReachedByStep } from '../../src/domain/path-progress.ts';
import { type ReplanResult, replanPath } from '../../src/domain/replan.ts';
import type { SkillProfile } from '../../src/domain/skill-profile.ts';
import {
  PROPERTY_RUN_COUNT,
  SKILL_GRAPH,
  excludedSkillIdsArbitrary,
  profileSkillsArbitrary,
  targetsArbitrary,
} from '../support/path-arbitraries.ts';

type Profile = Pick<SkillProfile, 'skills'>;

// The profile once a step is finished: the skill is known at the level, and a skill that already
// had a row keeps its years, which the user reports and no step changes.
function withLevelReached(profile: Profile, { skillId, level }: ReachedLevel): Profile {
  const row = profile.skills.find((skill) => skill.skillId === skillId);
  return {
    skills: [
      ...profile.skills.filter((skill) => skill.skillId !== skillId),
      { skillId, level, yearsOfExperience: row?.yearsOfExperience ?? 0 },
    ],
  };
}

function requireDiff({ diff }: ReplanResult): PathDiff {
  if (diff === null) throw new Error('replanning a stored version always answers a diff');
  return diff;
}

describe('replanPath over the 100 skills', () => {
  it('stores nothing when the same inputs are replanned', () => {
    fc.assert(
      fc.property(
        profileSkillsArbitrary,
        targetsArbitrary,
        excludedSkillIdsArbitrary,
        (skills, targets, excludedSkillIds) => {
          const profile: Profile = { skills };
          const goal = { targets, excludedSkillIds };
          const first = replanPath(undefined, profile, goal, SKILL_GRAPH);

          const second = replanPath(first.version, profile, goal, SKILL_GRAPH);

          expect(first.isNewVersion).toBe(true);
          expect(second.isNewVersion).toBe(false);
          expect(second.version).toEqual(first.version);
          expect(requireDiff(second)).toMatchObject({
            added: [],
            removed: [],
            completed: [],
            changed: [],
            moved: [],
            remainingHoursBefore: first.version.totalHours,
            remainingHoursAfter: first.version.totalHours,
          });
        },
      ),
      { numRuns: PROPERTY_RUN_COUNT },
    );
  });

  it('completes the next step alone, and adds no step and no hours, once it is done', () => {
    fc.assert(
      fc.property(
        profileSkillsArbitrary,
        targetsArbitrary,
        excludedSkillIdsArbitrary,
        (skills, targets, excludedSkillIds) => {
          const profile: Profile = { skills };
          const goal = { targets, excludedSkillIds };
          const first = replanPath(undefined, profile, goal, SKILL_GRAPH);
          const nextStep = first.version.steps.at(0);
          fc.pre(nextStep !== undefined);
          const reached = levelReachedByStep(first.version, nextStep.skillId, profile);

          const second = replanPath(
            first.version,
            withLevelReached(profile, reached),
            goal,
            SKILL_GRAPH,
          );

          const diff = requireDiff(second);
          expect(diff.completed.map(({ skillId }) => skillId)).toEqual([nextStep.skillId]);
          expect(diff.added).toEqual([]);
          expect(diff.removed).toEqual([]);
          expect(second.version.steps).toHaveLength(first.version.steps.length - 1);
          expect(diff.remainingHoursAfter).toBeLessThanOrEqual(diff.remainingHoursBefore);
        },
      ),
      { numRuns: PROPERTY_RUN_COUNT },
    );
  });

  it('empties the path once every step is done, and lists them all as completed', () => {
    fc.assert(
      fc.property(
        profileSkillsArbitrary,
        targetsArbitrary,
        excludedSkillIdsArbitrary,
        (skills, targets, excludedSkillIds) => {
          const profile: Profile = { skills };
          const goal = { targets, excludedSkillIds };
          const first = replanPath(undefined, profile, goal, SKILL_GRAPH);
          fc.pre(first.version.steps.length > 0);
          const everyStepDone = first.version.steps.reduce(
            (profileSoFar, { skillId }) =>
              withLevelReached(
                profileSoFar,
                levelReachedByStep(first.version, skillId, profileSoFar),
              ),
            profile,
          );

          const second = replanPath(first.version, everyStepDone, goal, SKILL_GRAPH);

          const diff = requireDiff(second);
          expect(second.version.steps).toEqual([]);
          expect(diff.completed.map(({ skillId }) => skillId)).toEqual(
            first.version.steps.map(({ skillId }) => skillId),
          );
          expect(diff.removed).toEqual([]);
          expect(diff.nextStepAfter).toBeNull();
        },
      ),
      { numRuns: PROPERTY_RUN_COUNT },
    );
  });
});

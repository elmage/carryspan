import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { analyzeGap } from '../../src/domain/gap-analysis.ts';
import { planLearningPath } from '../../src/domain/learning-path.ts';
import { loadSkillGraph } from '../../src/load-skill-graph.ts';
import { findDuplicateSkillIds, findPrerequisiteViolations } from '../support/path-invariants.ts';

// The real 100 skills and the real overlay, so a path is checked against the data it ships with.
const SKILL_GRAPH = loadSkillGraph();
const SKILL_IDS = SKILL_GRAPH.skills.map(({ id }) => id);
const PROPERTY_RUN_COUNT = 300;
// Bounds of the random inputs: wide enough to mix many skills, narrow enough that a goal often
// leaves part of the 100 skills out.
const MAXIMUM_PROFILE_SKILLS = 60;
const MAXIMUM_TARGETS = 40;
const MAXIMUM_EXCLUDED_SKILLS = 30;

const skillIdArbitrary = fc.constantFrom(...SKILL_IDS);
const levelArbitrary = fc.constantFrom(1, 2, 3, 4);
const profileSkillsArbitrary = fc.uniqueArray(
  fc.record({
    skillId: skillIdArbitrary,
    level: levelArbitrary,
    yearsOfExperience: fc.constant(1),
  }),
  { selector: ({ skillId }) => skillId, maxLength: MAXIMUM_PROFILE_SKILLS },
);
const targetsArbitrary = fc.uniqueArray(
  fc.record({ skillId: skillIdArbitrary, level: levelArbitrary }),
  { selector: ({ skillId }) => skillId, maxLength: MAXIMUM_TARGETS },
);
const excludedSkillIdsArbitrary = fc.uniqueArray(skillIdArbitrary, {
  maxLength: MAXIMUM_EXCLUDED_SKILLS,
});

describe('planLearningPath over the 100 skills', () => {
  it.each(SKILL_IDS)('plans skill %i alone from an empty profile, in order and once', (skillId) => {
    // Arrange
    const inputs = { profileSkills: [], excludedSkillIds: [] };

    // Act
    const path = planLearningPath(
      { skills: inputs.profileSkills },
      { targets: [{ skillId, level: 4 }], excludedSkillIds: inputs.excludedSkillIds },
      SKILL_GRAPH,
    );

    // Assert
    const last = path.steps.at(-1);
    expect(last).toMatchObject({ skillId, toLevel: 4 });
    expect(findDuplicateSkillIds(path)).toEqual([]);
    expect(findPrerequisiteViolations(path, inputs, SKILL_GRAPH)).toEqual([]);
  });

  it('never repeats a skill and numbers the steps from 1', () => {
    fc.assert(
      fc.property(
        profileSkillsArbitrary,
        targetsArbitrary,
        excludedSkillIdsArbitrary,
        (skills, targets, excludedSkillIds) => {
          const path = planLearningPath({ skills }, { targets, excludedSkillIds }, SKILL_GRAPH);

          expect(findDuplicateSkillIds(path)).toEqual([]);
          expect(path.steps.map(({ position }) => position)).toEqual(
            path.steps.map((_step, index) => index + 1),
          );
        },
      ),
      { numRuns: PROPERTY_RUN_COUNT },
    );
  });

  it('puts every unmet prerequisite before the skill that needs it', () => {
    fc.assert(
      fc.property(
        profileSkillsArbitrary,
        targetsArbitrary,
        excludedSkillIdsArbitrary,
        (skills, targets, excludedSkillIds) => {
          const path = planLearningPath({ skills }, { targets, excludedSkillIds }, SKILL_GRAPH);

          expect(
            findPrerequisiteViolations(
              path,
              { profileSkills: skills, excludedSkillIds },
              SKILL_GRAPH,
            ),
          ).toEqual([]);
        },
      ),
      { numRuns: PROPERTY_RUN_COUNT },
    );
  });

  it('holds exactly the steps of the gap analysis, and the sum of their hours', () => {
    fc.assert(
      fc.property(
        profileSkillsArbitrary,
        targetsArbitrary,
        excludedSkillIdsArbitrary,
        (skills, targets, excludedSkillIds) => {
          const goal = { targets, excludedSkillIds };
          const gap = analyzeGap({ skills }, goal, SKILL_GRAPH);

          const path = planLearningPath({ skills }, goal, SKILL_GRAPH);

          expect(
            path.steps.map(({ skillId }) => skillId).toSorted((first, second) => first - second),
          ).toEqual(gap.steps.map(({ skillId }) => skillId));
          expect(path.totalHours).toBe(gap.steps.reduce((sum, { hours }) => sum + hours, 0));
        },
      ),
      { numRuns: PROPERTY_RUN_COUNT },
    );
  });

  it('gives the same path for the same lists in the opposite order', () => {
    fc.assert(
      fc.property(
        profileSkillsArbitrary,
        targetsArbitrary,
        excludedSkillIdsArbitrary,
        (skills, targets, excludedSkillIds) => {
          const path = planLearningPath({ skills }, { targets, excludedSkillIds }, SKILL_GRAPH);

          const reversed = planLearningPath(
            { skills: skills.toReversed() },
            { targets: targets.toReversed(), excludedSkillIds: excludedSkillIds.toReversed() },
            SKILL_GRAPH,
          );

          expect(reversed).toEqual(path);
        },
      ),
      { numRuns: PROPERTY_RUN_COUNT },
    );
  });
});

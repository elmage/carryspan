import { describe, expect, it } from 'vitest';

import type { GoalSkills } from '../../src/domain/gap-analysis.ts';
import { type PathVersion, planLearningPath } from '../../src/domain/learning-path.ts';
import { replanPath } from '../../src/domain/replan.ts';
import type { SkillProfile } from '../../src/domain/skill-profile.ts';
import {
  AI,
  AI_ENGINEERING,
  DOCKER,
  EXAMPLE_1_GOAL,
  EXAMPLE_3_GOAL,
  OPENAI_API,
  PERSONA_SKILL_GRAPH,
  PERSONA_SKILLS,
  PYTHON,
  REDIS,
  withPersonaSkills,
} from '../support/persona-skill-graph.ts';

type Profile = Pick<SkillProfile, 'skills'>;

const PERSONA: Profile = { skills: PERSONA_SKILLS };
const AI_DONE = { skillId: AI, level: 1, yearsOfExperience: 0 } as const;
const OPENAI_API_DONE = { skillId: OPENAI_API, level: 2, yearsOfExperience: 0 } as const;

// Version 1 is the path of example 1, planned from the persona before any step was done.
const EXAMPLE_1_VERSION: PathVersion = {
  version: 1,
  ...planLearningPath(PERSONA, EXAMPLE_1_GOAL, PERSONA_SKILL_GRAPH),
};

function replan(previous: PathVersion | undefined, profile: Profile, goal: GoalSkills) {
  return replanPath(previous, profile, goal, PERSONA_SKILL_GRAPH);
}

function skillIdsOf(version: PathVersion): number[] {
  return version.steps.map(({ skillId }) => skillId);
}

describe('replanPath', () => {
  describe('with no previous version', () => {
    it('plans version 1 of example 1, with no diff', () => {
      // Arrange, Act
      const result = replan(undefined, PERSONA, EXAMPLE_1_GOAL);

      // Assert
      expect(result.isNewVersion).toBe(true);
      expect(result.diff).toBeNull();
      expect(result.version).toEqual(EXAMPLE_1_VERSION);
      expect(result.version.totalHours).toBe(302);
    });
  });

  describe('when nothing changed', () => {
    it('keeps the previous version and does not store a new one', () => {
      const result = replan(EXAMPLE_1_VERSION, PERSONA, EXAMPLE_1_GOAL);

      expect(result.isNewVersion).toBe(false);
      expect(result.version).toEqual(EXAMPLE_1_VERSION);
    });

    it('answers a diff with every list empty and the same hours and next step', () => {
      const { diff } = replan(EXAMPLE_1_VERSION, PERSONA, EXAMPLE_1_GOAL);

      expect(diff).toEqual({
        added: [],
        removed: [],
        completed: [],
        changed: [],
        moved: [],
        remainingHoursBefore: 302,
        remainingHoursAfter: 302,
        nextStepBefore: AI,
        nextStepAfter: AI,
      });
    });

    it('stores nothing when the same replan is asked for twice in a row', () => {
      const first = replan(EXAMPLE_1_VERSION, withPersonaSkills(AI_DONE), EXAMPLE_1_GOAL);

      const second = replan(first.version, withPersonaSkills(AI_DONE), EXAMPLE_1_GOAL);

      expect(first.isNewVersion).toBe(true);
      expect(second.isNewVersion).toBe(false);
      expect(second.version).toEqual(first.version);
    });
  });

  describe('when the profile changed (example 2: AI and OpenAI API done)', () => {
    const result = replan(
      EXAMPLE_1_VERSION,
      withPersonaSkills(AI_DONE, OPENAI_API_DONE),
      EXAMPLE_1_GOAL,
    );

    it('stores version 2 with the eight steps that are left, 266 hours', () => {
      expect(result.isNewVersion).toBe(true);
      expect(result.version.version).toBe(2);
      expect(result.version.totalHours).toBe(266);
      expect(result.version.steps.map(({ position }) => position)).toEqual([
        1, 2, 3, 4, 5, 6, 7, 8,
      ]);
    });

    it('does not bring the finished skills back', () => {
      expect(skillIdsOf(result.version)).not.toContain(AI);
      expect(skillIdsOf(result.version)).not.toContain(OPENAI_API);
    });

    it('answers the diff of example 2', () => {
      expect(result.diff).toMatchObject({
        remainingHoursBefore: 270,
        remainingHoursAfter: 266,
        nextStepBefore: PYTHON,
        nextStepAfter: PYTHON,
      });
      expect(result.diff?.completed.map(({ skillId }) => skillId)).toEqual([AI, OPENAI_API]);
      expect(result.diff?.changed.map(({ skillId }) => skillId)).toEqual([AI_ENGINEERING]);
    });

    it('numbers the next version from the one it replaces', () => {
      const next = replan(result.version, withPersonaSkills(AI_DONE, OPENAI_API_DONE), {
        ...EXAMPLE_1_GOAL,
        excludedSkillIds: [DOCKER],
      });

      expect(next.version.version).toBe(3);
    });
  });

  describe('when the goal changed (example 3: Docker out, Redis in)', () => {
    it('stores version 2 of 246 hours with Python first', () => {
      const result = replan(EXAMPLE_1_VERSION, PERSONA, EXAMPLE_3_GOAL);

      expect(result.isNewVersion).toBe(true);
      expect(result.version.version).toBe(2);
      expect(result.version.totalHours).toBe(246);
      expect(result.version.steps[0]?.skillId).toBe(PYTHON);
    });

    it('answers the diff of example 3', () => {
      const { diff } = replan(EXAMPLE_1_VERSION, PERSONA, EXAMPLE_3_GOAL);

      expect(diff?.added.map(({ skillId }) => skillId)).toEqual([REDIS]);
      expect(diff?.removed.map(({ reason }) => reason)).toEqual(['excluded', 'excluded']);
      expect(diff).toMatchObject({
        remainingHoursBefore: 302,
        remainingHoursAfter: 246,
        nextStepBefore: AI,
        nextStepAfter: PYTHON,
      });
    });
  });

  describe('a stored version that differs from the plan in any field', () => {
    it.each([
      ['its warnings', { ...EXAMPLE_1_VERSION, warnings: [] }],
      [
        'the brief of a step',
        {
          ...EXAMPLE_1_VERSION,
          steps: EXAMPLE_1_VERSION.steps.map((step, index) =>
            index === 0 ? { ...step, brief: 'An older brief.' } : step,
          ),
        },
      ],
    ])('is replaced by a new version when only %s differ', (_name, previous) => {
      const result = replan(previous, PERSONA, EXAMPLE_1_GOAL);

      expect(result.isNewVersion).toBe(true);
      expect(result.version.version).toBe(2);
      expect(result.version.steps).toEqual(EXAMPLE_1_VERSION.steps);
    });
  });
});

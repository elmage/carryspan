import { describe, expect, it } from 'vitest';

import type { GoalSkills } from '../../src/domain/gap-analysis.ts';
import { type PathVersion, planLearningPath } from '../../src/domain/learning-path.ts';
import { diffPathVersions } from '../../src/domain/path-diff.ts';
import { trackProgress } from '../../src/domain/path-progress.ts';
import type { SkillProfile } from '../../src/domain/skill-profile.ts';
import {
  AI,
  AI_ENGINEER_RAG_TARGETS,
  AI_ENGINEERING,
  CLAUDE_CODE,
  DOCKER,
  EXAMPLE_1_GOAL,
  EXAMPLE_3_GOAL,
  LANGCHAIN,
  OPENAI_API,
  PERSONA_SKILL_GRAPH,
  PERSONA_SKILLS,
  POSTGRESQL,
  PROMPT_ENGINEERING,
  PYTHON,
  RAG,
  REDIS,
  withPersonaSkills,
} from '../support/persona-skill-graph.ts';

type Profile = Pick<SkillProfile, 'skills'>;

const PERSONA: Profile = { skills: PERSONA_SKILLS };
const AI_DONE = { skillId: AI, level: 1, yearsOfExperience: 0 } as const;
const OPENAI_API_DONE = { skillId: OPENAI_API, level: 2, yearsOfExperience: 0 } as const;

function planFor(profile: Profile, goal: GoalSkills) {
  return planLearningPath(profile, goal, PERSONA_SKILL_GRAPH);
}

// Version 1 is the path of example 1, planned from the persona before any step was done.
const EXAMPLE_1_VERSION: PathVersion = { version: 1, ...planFor(PERSONA, EXAMPLE_1_GOAL) };

// The replan: the old version as it stands for this profile, against the new plan for it.
function replanDiff(profile: Profile, goal: GoalSkills, previous = EXAMPLE_1_VERSION) {
  return diffPathVersions(
    trackProgress(previous, profile),
    planFor(profile, goal),
    goal.excludedSkillIds,
  );
}

function skillIdsOf(steps: readonly { readonly skillId: number }[]): number[] {
  return steps.map(({ skillId }) => skillId);
}

describe('diffPathVersions', () => {
  describe('example 2 of docs/domain.md: AI and OpenAI API done, same goal', () => {
    const diff = replanDiff(withPersonaSkills(AI_DONE, OPENAI_API_DONE), EXAMPLE_1_GOAL);

    it('lists the two finished steps as completed, in the order of the old version', () => {
      expect(skillIdsOf(diff.completed)).toEqual([AI, OPENAI_API]);
    });

    it('adds and removes nothing', () => {
      expect(diff.added).toEqual([]);
      expect(diff.removed).toEqual([]);
    });

    it('lists AI Engineering as changed: its sibling OpenAI API is known now, 24 hours to 20', () => {
      expect(diff.changed).toEqual([
        {
          skillId: AI_ENGINEERING,
          before: { fromLevel: 0, toLevel: 2, hours: 24 },
          after: { fromLevel: 0, toLevel: 2, hours: 20 },
        },
      ]);
    });

    it('lists the swap of LangChain and AI Engineering as moved, in the order of the new version', () => {
      expect(diff.moved).toEqual([
        { skillId: AI_ENGINEERING, fromPosition: 8, toPosition: 5 },
        { skillId: LANGCHAIN, fromPosition: 7, toPosition: 6 },
      ]);
    });

    it('counts the old version as it stands: 270 hours left, Python next, then 266 hours', () => {
      expect(diff).toMatchObject({
        remainingHoursBefore: 270,
        remainingHoursAfter: 266,
        nextStepBefore: PYTHON,
        nextStepAfter: PYTHON,
      });
    });

    it('reports a finished step as the path step it was stored as, with no state', () => {
      expect(diff.completed[0]).toEqual(EXAMPLE_1_VERSION.steps[0]);
      expect(diff.completed[0]).not.toHaveProperty('state');
    });
  });

  describe('example 3 of docs/domain.md: Docker and Prompt Engineering removed, Redis added', () => {
    const diff = replanDiff(PERSONA, EXAMPLE_3_GOAL);

    it('adds Redis', () => {
      expect(skillIdsOf(diff.added)).toEqual([REDIS]);
    });

    it('removes Docker and Prompt Engineering as excluded, in the order of the old version', () => {
      expect(diff.removed.map(({ step, reason }) => [step.skillId, reason])).toEqual([
        [PROMPT_ENGINEERING, 'excluded'],
        [DOCKER, 'excluded'],
      ]);
    });

    it('completes and changes nothing', () => {
      expect(diff.completed).toEqual([]);
      expect(diff.changed).toEqual([]);
    });

    it('moves Python, AI and OpenAI API, by position in the full versions', () => {
      expect(diff.moved).toEqual([
        { skillId: PYTHON, fromPosition: 3, toPosition: 1 },
        { skillId: AI, fromPosition: 1, toPosition: 2 },
        { skillId: OPENAI_API, fromPosition: 2, toPosition: 3 },
      ]);
    });

    it('does not move PostgreSQL: its position falls from 5 to 4, its rank does not', () => {
      expect(skillIdsOf(diff.moved)).not.toContain(POSTGRESQL);
    });

    it('drops from 302 to 246 hours, and the next step goes from AI to Python', () => {
      expect(diff).toMatchObject({
        remainingHoursBefore: 302,
        remainingHoursAfter: 246,
        nextStepBefore: AI,
        nextStepAfter: PYTHON,
      });
    });
  });

  describe('a step the new version no longer has', () => {
    it('is removed as not-in-goal when the user deleted its target and did not exclude it', () => {
      const goal: GoalSkills = {
        targets: AI_ENGINEER_RAG_TARGETS.filter(({ skillId }) => skillId !== CLAUDE_CODE),
        excludedSkillIds: [],
      };

      const diff = replanDiff(PERSONA, goal);

      expect(diff.removed.map(({ step, reason }) => [step.skillId, reason])).toEqual([
        [CLAUDE_CODE, 'not-in-goal'],
      ]);
      expect(diff.completed).toEqual([]);
    });

    it('is completed, not removed, when it is done and the user excluded it as well', () => {
      const profile = withPersonaSkills({ skillId: DOCKER, level: 2, yearsOfExperience: 0.5 });
      const goal: GoalSkills = { ...EXAMPLE_1_GOAL, excludedSkillIds: [DOCKER] };

      const diff = replanDiff(profile, goal);

      expect(skillIdsOf(diff.completed)).toEqual([DOCKER]);
      expect(skillIdsOf(diff.removed.map(({ step }) => step))).not.toContain(DOCKER);
    });

    it('lists completed and removed steps in the order of the old version', () => {
      const profile = withPersonaSkills(AI_DONE, OPENAI_API_DONE);
      const goal: GoalSkills = { targets: [{ skillId: REDIS, level: 2 }], excludedSkillIds: [] };

      const diff = replanDiff(profile, goal);

      expect(skillIdsOf(diff.completed)).toEqual([AI, OPENAI_API]);
      expect(diff.removed.map(({ step }) => step.skillId)).toEqual([
        PYTHON,
        PROMPT_ENGINEERING,
        POSTGRESQL,
        DOCKER,
        LANGCHAIN,
        AI_ENGINEERING,
        CLAUDE_CODE,
        RAG,
      ]);
      expect(diff.removed.every(({ reason }) => reason === 'not-in-goal')).toBe(true);
    });
  });

  describe('a skill that is in both versions', () => {
    it('is changed, with a smaller step, when its target rises above the level it finished at', () => {
      const profile = withPersonaSkills(AI_DONE);
      const goal: GoalSkills = {
        ...EXAMPLE_1_GOAL,
        targets: EXAMPLE_1_GOAL.targets.map((target) =>
          target.skillId === AI ? { ...target, level: 2 } : target,
        ),
      };

      const diff = replanDiff(profile, goal);

      expect(diff.changed).toContainEqual({
        skillId: AI,
        before: { fromLevel: 0, toLevel: 1, hours: 8 },
        after: { fromLevel: 1, toLevel: 2, hours: 16 },
      });
      expect(skillIdsOf(diff.completed)).not.toContain(AI);
    });
  });

  describe('the order of the lists', () => {
    it('lists added steps in the order of the new path, not by skill id', () => {
      const onlyAi: GoalSkills = { targets: [{ skillId: AI, level: 1 }], excludedSkillIds: [] };
      const previous: PathVersion = { version: 1, ...planFor(PERSONA, onlyAi) };
      const nextPath = planFor(PERSONA, EXAMPLE_1_GOAL);

      const diff = diffPathVersions(trackProgress(previous, PERSONA), nextPath, []);

      const pathOrder = skillIdsOf(nextPath.steps).filter((skillId) => skillId !== AI);
      expect(skillIdsOf(diff.added)).toEqual(pathOrder);
      expect(skillIdsOf(diff.added)).not.toEqual(
        skillIdsOf(diff.added).toSorted((first, second) => first - second),
      );
    });
  });

  describe('a replan that changes nothing', () => {
    it('answers empty lists, and the same hours and next step before and after', () => {
      const diff = replanDiff(PERSONA, EXAMPLE_1_GOAL);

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
  });

  describe('a goal that is met already', () => {
    it('has no next step and no hours after, and removes every open step', () => {
      const goal: GoalSkills = { targets: [{ skillId: REDIS, level: 1 }], excludedSkillIds: [] };

      const diff = replanDiff(PERSONA, goal);

      expect(diff).toMatchObject({
        remainingHoursBefore: 302,
        remainingHoursAfter: 0,
        nextStepBefore: AI,
        nextStepAfter: null,
      });
      expect(diff.removed).toHaveLength(EXAMPLE_1_VERSION.steps.length);
    });
  });
});

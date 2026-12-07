import { describe, expect, it } from 'vitest';

import { UnknownSkillError } from '../../src/domain/errors.ts';
import { type GoalSkills, analyzeGap } from '../../src/domain/gap-analysis.ts';
import { type LearningPath, planLearningPath } from '../../src/domain/learning-path.ts';
import type { SkillProfile } from '../../src/domain/skill-profile.ts';
import {
  AI,
  AI_ENGINEER_RAG_TARGETS,
  AI_ENGINEERING,
  CLAUDE_CODE,
  DOCKER,
  LANGCHAIN,
  OPENAI_API,
  PERSONA_SKILL_GRAPH,
  PERSONA_SKILLS,
  POSTGRESQL,
  PROMPT_ENGINEERING,
  PYTHON,
  RAG,
  REDIS,
} from '../support/persona-skill-graph.ts';

const EXAMPLE_1_GOAL: GoalSkills = { targets: AI_ENGINEER_RAG_TARGETS, excludedSkillIds: [] };
const EXAMPLE_3_GOAL: GoalSkills = {
  targets: [...AI_ENGINEER_RAG_TARGETS, { skillId: REDIS, level: 2 }],
  excludedSkillIds: [DOCKER, PROMPT_ENGINEERING],
};
// She marks AI and OpenAI API done (example 2): the profile now holds both at their targets.
const EXAMPLE_2_SKILLS: SkillProfile['skills'] = [
  ...PERSONA_SKILLS,
  { skillId: AI, level: 1, yearsOfExperience: 0 },
  { skillId: OPENAI_API, level: 2, yearsOfExperience: 0 },
];

function plan(skills = PERSONA_SKILLS, goal: GoalSkills = EXAMPLE_1_GOAL) {
  return planLearningPath({ skills }, goal, PERSONA_SKILL_GRAPH);
}

function skillIdsAndHours(path: LearningPath): (readonly [number, number])[] {
  return path.steps.map(({ skillId, hours }) => [skillId, hours]);
}

describe('planLearningPath', () => {
  it('plans example 1 of docs/domain.md: ten steps, 302 hours', () => {
    // Arrange, Act
    const path = plan();

    // Assert
    expect(skillIdsAndHours(path)).toEqual([
      [AI, 8],
      [OPENAI_API, 24],
      [PYTHON, 56],
      [PROMPT_ENGINEERING, 56],
      [POSTGRESQL, 14],
      [DOCKER, 16],
      [LANGCHAIN, 24],
      [AI_ENGINEERING, 24],
      [CLAUDE_CODE, 24],
      [RAG, 56],
    ]);
    expect(path.totalHours).toBe(302);
    expect(path.warnings).toEqual([
      { code: 'family-not-known', severity: 'info', skillIds: [POSTGRESQL] },
      { code: 'large-plan', severity: 'warning', skillIds: [] },
    ]);
  });

  it('plans example 2 after two steps are done: AI Engineering is cheaper and moves up', () => {
    const path = plan(EXAMPLE_2_SKILLS);

    expect(skillIdsAndHours(path)).toEqual([
      [PYTHON, 56],
      [PROMPT_ENGINEERING, 56],
      [POSTGRESQL, 14],
      [DOCKER, 16],
      [AI_ENGINEERING, 20],
      [LANGCHAIN, 24],
      [CLAUDE_CODE, 24],
      [RAG, 56],
    ]);
    expect(path.totalHours).toBe(266);
    expect(path.warnings.map(({ code }) => code)).toEqual(['family-not-known', 'large-plan']);
  });

  it('plans example 3 after the goal is edited: Python, AI and OpenAI API lead', () => {
    const path = plan(PERSONA_SKILLS, EXAMPLE_3_GOAL);

    expect(skillIdsAndHours(path)).toEqual([
      [PYTHON, 56],
      [AI, 8],
      [OPENAI_API, 24],
      [POSTGRESQL, 14],
      [REDIS, 16],
      [LANGCHAIN, 24],
      [AI_ENGINEERING, 24],
      [CLAUDE_CODE, 24],
      [RAG, 56],
    ]);
    expect(path.totalHours).toBe(246);
    expect(path.warnings).toEqual([
      {
        code: 'excluded-prerequisite',
        severity: 'warning',
        skillIds: [RAG, PROMPT_ENGINEERING],
      },
      { code: 'family-not-known', severity: 'info', skillIds: [POSTGRESQL] },
    ]);
  });

  it('numbers the steps from 1 in path order', () => {
    expect(plan().steps.map(({ position }) => position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('writes the baseline brief of each step', () => {
    const python = plan().steps.find(({ skillId }) => skillId === PYTHON);

    expect(python?.brief).toBe(
      'Learn Python to advanced: designs and reviews; debugs without help. ' +
        'Your goal asks for it, and AI Engineering builds on it. About 56 hours.',
    );
  });

  it('keeps the terms and the warnings of the gap analysis, and only orders the steps', () => {
    const gap = analyzeGap({ skills: PERSONA_SKILLS }, EXAMPLE_1_GOAL, PERSONA_SKILL_GRAPH);

    const path = plan();

    expect(
      path.steps
        .map(({ skillId, fromLevel, toLevel, hours, origin, requiredBy }) => ({
          skillId,
          fromLevel,
          toLevel,
          hours,
          origin,
          requiredBy,
        }))
        .toSorted((first, second) => first.skillId - second.skillId),
    ).toEqual(gap.steps);
    expect(path.warnings).toEqual(gap.warnings);
  });

  it('answers an empty path and the goal-already-met warning when nothing is left to learn', () => {
    const path = plan(PERSONA_SKILLS, {
      targets: [{ skillId: REDIS, level: 1 }],
      excludedSkillIds: [],
    });

    expect(path).toEqual({
      steps: [],
      totalHours: 0,
      warnings: [{ code: 'goal-already-met', severity: 'info', skillIds: [] }],
    });
  });

  it('throws UnknownSkillError for a target that is not in the graph', () => {
    const goal: GoalSkills = { targets: [{ skillId: 999_999, level: 1 }], excludedSkillIds: [] };

    expect(() => plan(PERSONA_SKILLS, goal)).toThrow(UnknownSkillError);
  });
});

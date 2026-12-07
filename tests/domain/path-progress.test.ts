import { describe, expect, it } from 'vitest';

import { PathStepNotFoundError } from '../../src/domain/errors.ts';
import { type PathVersion, planLearningPath } from '../../src/domain/learning-path.ts';
import {
  type PathProgress,
  levelReachedByStep,
  trackProgress,
} from '../../src/domain/path-progress.ts';
import {
  AI,
  DOCKER,
  EXAMPLE_1_GOAL,
  OPENAI_API,
  PERSONA_SKILL_GRAPH,
  PERSONA_SKILLS,
  PHP,
  PYTHON,
  RAG,
  withPersonaSkills,
} from '../support/persona-skill-graph.ts';

// Example 1 of docs/domain.md section 10, stored as version 1.
const EXAMPLE_1_VERSION: PathVersion = {
  version: 1,
  ...planLearningPath({ skills: PERSONA_SKILLS }, EXAMPLE_1_GOAL, PERSONA_SKILL_GRAPH),
};

const AI_DONE = { skillId: AI, level: 1, yearsOfExperience: 0 } as const;
const OPENAI_API_DONE = { skillId: OPENAI_API, level: 2, yearsOfExperience: 0 } as const;

function stateOf(progress: PathProgress, skillId: number): string | undefined {
  return progress.steps.find((step) => step.skillId === skillId)?.state;
}

describe('trackProgress', () => {
  it('reads a fresh version as all open: AI is next and 302 hours remain', () => {
    // Arrange, Act
    const progress = trackProgress(EXAMPLE_1_VERSION, { skills: PERSONA_SKILLS });

    // Assert
    expect(progress.steps.every(({ state }) => state === 'open')).toBe(true);
    expect(progress.nextStep).toBe(AI);
    expect(progress.remainingHours).toBe(302);
  });

  it('keeps the version, its steps in order and its warnings as they were stored', () => {
    const progress = trackProgress(EXAMPLE_1_VERSION, { skills: PERSONA_SKILLS });

    expect(progress.version).toBe(1);
    expect(progress.totalHours).toBe(EXAMPLE_1_VERSION.totalHours);
    expect(progress.warnings).toEqual(EXAMPLE_1_VERSION.warnings);
    expect(progress.steps.map(({ skillId, position }) => [skillId, position])).toEqual(
      EXAMPLE_1_VERSION.steps.map(({ skillId, position }) => [skillId, position]),
    );
  });

  it('marks AI done once the profile holds it at its target level: OpenAI API is next', () => {
    const progress = trackProgress(EXAMPLE_1_VERSION, withPersonaSkills(AI_DONE));

    expect(stateOf(progress, AI)).toBe('done');
    expect(progress.nextStep).toBe(OPENAI_API);
    expect(progress.remainingHours).toBe(294);
  });

  it('marks AI and OpenAI API done (example 2): Python is next and 270 hours remain', () => {
    const progress = trackProgress(EXAMPLE_1_VERSION, withPersonaSkills(AI_DONE, OPENAI_API_DONE));

    expect(progress.nextStep).toBe(PYTHON);
    expect(progress.remainingHours).toBe(270);
  });

  it('does not recompute hours: every step keeps the hours it was stored with', () => {
    const progress = trackProgress(EXAMPLE_1_VERSION, withPersonaSkills(AI_DONE, OPENAI_API_DONE));

    expect(progress.steps.map(({ skillId, hours }) => [skillId, hours])).toEqual(
      EXAMPLE_1_VERSION.steps.map(({ skillId, hours }) => [skillId, hours]),
    );
  });

  it('marks a step done out of order and leaves the next step where it was', () => {
    const progress = trackProgress(
      EXAMPLE_1_VERSION,
      withPersonaSkills({ skillId: DOCKER, level: 2, yearsOfExperience: 0.5 }),
    );

    expect(stateOf(progress, DOCKER)).toBe('done');
    expect(progress.nextStep).toBe(AI);
    expect(progress.remainingHours).toBe(286);
  });

  it('keeps a step open while the profile level is below its target', () => {
    const progress = trackProgress(
      EXAMPLE_1_VERSION,
      withPersonaSkills({ skillId: PYTHON, level: 2, yearsOfExperience: 0 }),
    );

    expect(stateOf(progress, PYTHON)).toBe('open');
  });

  it('has no next step and no hours left when every step is done', () => {
    const everyStepDone = EXAMPLE_1_VERSION.steps.map(({ skillId, toLevel }) => ({
      skillId,
      level: toLevel,
      yearsOfExperience: 0,
    }));

    const progress = trackProgress(EXAMPLE_1_VERSION, { skills: everyStepDone });

    expect(progress.steps.every(({ state }) => state === 'done')).toBe(true);
    expect(progress.nextStep).toBeNull();
    expect(progress.remainingHours).toBe(0);
  });

  it('has no next step for a version with no steps', () => {
    const empty: PathVersion = { version: 3, steps: [], totalHours: 0, warnings: [] };

    expect(trackProgress(empty, { skills: PERSONA_SKILLS })).toEqual({
      ...empty,
      nextStep: null,
      remainingHours: 0,
    });
  });
});

describe('levelReachedByStep', () => {
  it('answers the target level of the step: the skill becomes known at that level', () => {
    expect(levelReachedByStep(EXAMPLE_1_VERSION, RAG, { skills: PERSONA_SKILLS })).toEqual({
      skillId: RAG,
      level: 3,
    });
  });

  it('never lowers a level: a profile above the target keeps its level', () => {
    const profile = withPersonaSkills({ skillId: PYTHON, level: 4, yearsOfExperience: 1 });

    expect(levelReachedByStep(EXAMPLE_1_VERSION, PYTHON, profile)).toEqual({
      skillId: PYTHON,
      level: 4,
    });
  });

  it('raises a level that is partway there to the target', () => {
    const profile = withPersonaSkills({ skillId: PYTHON, level: 2, yearsOfExperience: 1 });

    expect(levelReachedByStep(EXAMPLE_1_VERSION, PYTHON, profile)).toEqual({
      skillId: PYTHON,
      level: 3,
    });
  });

  it('throws PathStepNotFoundError for a skill that is not a step of the version', () => {
    const run = (): unknown =>
      levelReachedByStep(EXAMPLE_1_VERSION, PHP, { skills: PERSONA_SKILLS });

    expect(run).toThrow(PathStepNotFoundError);
    expect(run).toThrow(`Skill ${String(PHP)} is not a step of path version 1`);
  });
});

import { afterEach, describe, expect, it } from 'vitest';

import type { LearningPath } from '../../../src/domain/learning-path.ts';
import type { App } from '../../../src/http/app.ts';
import { buildTestApp } from '../../support/build-test-app.ts';
import type { ErrorBody } from '../../support/error-body.ts';
import { type Spec, exampleBody } from '../../support/openapi-example.ts';
import {
  AI,
  AI_ENGINEER_RAG_TARGETS,
  AI_ENGINEERING,
  CLAUDE_CODE,
  DOCKER,
  LANGCHAIN,
  OPENAI_API,
  PERSONA_SKILLS,
  POSTGRESQL,
  PROMPT_ENGINEERING,
  PYTHON,
  RAG,
  REDIS,
} from '../../support/persona-skill-graph.ts';

const UNKNOWN_SKILL_ID = 999_999;
const UNUSED_PROFILE_ID = 4_242;
const LEARNING_PATH_PATH = '/skill-profiles/{id}/learning-path';

const PERSONA_PROFILE = {
  skills: PERSONA_SKILLS,
  goal: { type: 'role', text: 'AI engineer building RAG apps' },
  dailyMinutes: 60,
};

// Example 1 of docs/domain.md section 10: the template as it is.
const EXAMPLE_1_GOAL = { targets: AI_ENGINEER_RAG_TARGETS, excludedSkillIds: [] };

// Example 3: Redis added, Docker and Prompt Engineering removed.
const EXAMPLE_3_GOAL = {
  targets: [...AI_ENGINEER_RAG_TARGETS, { skillId: REDIS, level: 2 }],
  excludedSkillIds: [DOCKER, PROMPT_ENGINEERING],
};

function hoursBySkill({ steps }: LearningPath): (readonly [number, number])[] {
  return steps.map(({ skillId, hours }) => [skillId, hours]);
}

describe('learning path routes', () => {
  const apps: App[] = [];

  const build = async (): Promise<App> => {
    const app = await buildTestApp();
    apps.push(app);
    return app;
  };

  const createProfile = async (app: App, payload: object = PERSONA_PROFILE): Promise<number> => {
    const response = await app.inject({ method: 'POST', url: '/skill-profiles', payload });
    expect(response.statusCode).toBe(201);
    return response.json<{ id: number }>().id;
  };

  const planPath = (app: App, id: number | string, payload: object) =>
    app.inject({ method: 'POST', url: `/skill-profiles/${String(id)}/learning-path`, payload });

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
  });

  describe('POST /skill-profiles/:id/learning-path', () => {
    it('answers example 1 of docs/domain.md from the real skill data: 302 hours', async () => {
      // Arrange
      const app = await build();
      const id = await createProfile(app);

      // Act
      const response = await planPath(app, id, EXAMPLE_1_GOAL);

      // Assert
      expect(response.statusCode).toBe(200);
      const path = response.json<LearningPath>();
      expect(hoursBySkill(path)).toEqual([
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
      expect(path.steps.map(({ position }) => position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      expect(path.totalHours).toBe(302);
      expect(path.warnings.map(({ code }) => code)).toEqual(['family-not-known', 'large-plan']);
    });

    it('answers example 3 after the goal is edited: Python first, 246 hours', async () => {
      const app = await build();
      const id = await createProfile(app);

      const path = (await planPath(app, id, EXAMPLE_3_GOAL)).json<LearningPath>();

      expect(path.steps.map(({ skillId }) => skillId)).toEqual([
        PYTHON,
        AI,
        OPENAI_API,
        POSTGRESQL,
        REDIS,
        LANGCHAIN,
        AI_ENGINEERING,
        CLAUDE_CODE,
        RAG,
      ]);
      expect(path.totalHours).toBe(246);
      expect(path.warnings.map(({ code }) => code)).toEqual([
        'excluded-prerequisite',
        'family-not-known',
      ]);
    });

    it('gives every step its baseline brief', async () => {
      const app = await build();
      const id = await createProfile(app);

      const path = (await planPath(app, id, EXAMPLE_1_GOAL)).json<LearningPath>();

      expect(path.steps.find(({ skillId }) => skillId === PYTHON)?.brief).toBe(
        'Learn Python to advanced: designs and reviews; debugs without help. ' +
          'Your goal asks for it, and AI Engineering builds on it. About 56 hours.',
      );
      expect(path.steps.every(({ brief }) => brief.endsWith(' hours.'))).toBe(true);
    });

    it('stores nothing: the profile reads the same before and after', async () => {
      const app = await build();
      const id = await createProfile(app);
      const before = await app.inject({ method: 'GET', url: `/skill-profiles/${String(id)}` });

      await planPath(app, id, EXAMPLE_3_GOAL);

      const after = await app.inject({ method: 'GET', url: `/skill-profiles/${String(id)}` });
      expect(after.json<unknown>()).toEqual(before.json<unknown>());
    });

    it('answers 404 for a profile that was never stored', async () => {
      const app = await build();

      const response = await planPath(app, UNUSED_PROFILE_ID, EXAMPLE_1_GOAL);

      expect(response.statusCode).toBe(404);
      expect(response.json<ErrorBody>()).toEqual({
        code: 'skill-profile-not-found',
        message: `Skill profile ${String(UNUSED_PROFILE_ID)} not found`,
      });
    });

    it.each(['abc', '0', '007'])('answers 400 for the profile id %s', async (id) => {
      const app = await build();

      const response = await planPath(app, id, EXAMPLE_1_GOAL);

      expect(response.statusCode).toBe(400);
      expect(response.json<ErrorBody>().issues?.[0]).toMatch(/^params\/id/);
    });

    it('answers 400 unknown-skill for a target that is not in the graph', async () => {
      const app = await build();
      const id = await createProfile(app);
      const goal = { targets: [{ skillId: UNKNOWN_SKILL_ID, level: 2 }], excludedSkillIds: [] };

      const response = await planPath(app, id, goal);

      expect(response.statusCode).toBe(400);
      expect(response.json<ErrorBody>()).toEqual({
        code: 'unknown-skill',
        message: `Unknown target skill id: ${String(UNKNOWN_SKILL_ID)}`,
      });
    });

    it('answers 400 invalid-goal for a target listed twice', async () => {
      const app = await build();
      const id = await createProfile(app);
      const targets = [
        { skillId: REDIS, level: 1 },
        { skillId: REDIS, level: 2 },
      ];

      const response = await planPath(app, id, { targets, excludedSkillIds: [] });

      expect(response.statusCode).toBe(400);
      expect(response.json<ErrorBody>()).toMatchObject({
        code: 'invalid-goal',
        issues: [`target skill ${String(REDIS)} is listed more than once`],
      });
    });

    it.each([
      ['a target at level 0', { targets: [{ skillId: REDIS, level: 0 }] }, 'targets/0/level'],
      ['no targets list', { targets: undefined }, 'targets'],
      ['no exclusions list', { excludedSkillIds: undefined }, 'excludedSkillIds'],
    ])('answers 400 for %s and says where', async (_name, overrides, path) => {
      const app = await build();
      const id = await createProfile(app);

      const response = await planPath(app, id, { ...EXAMPLE_3_GOAL, ...overrides });

      expect(response.statusCode).toBe(400);
      const body = response.json<ErrorBody>();
      expect(body.code).toBe('invalid-request');
      expect(body.issues?.[0]).toMatch(new RegExp(`^body/${path}`));
    });
  });

  describe('the OpenAPI document', () => {
    it('shows an example body that reproduces example 3 in /docs with Try it out', async () => {
      // Arrange
      const app = await build();
      const spec = (await app.inject({ method: 'GET', url: '/docs/json' })).json<Spec>();
      const id = await createProfile(app, exampleBody(spec, '/skill-profiles'));

      // Act
      const response = await planPath(app, id, exampleBody(spec, LEARNING_PATH_PATH));

      // Assert
      expect(response.statusCode).toBe(200);
      expect(response.json<LearningPath>().totalHours).toBe(246);
    });
  });
});

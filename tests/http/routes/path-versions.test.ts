import { afterEach, describe, expect, it } from 'vitest';

import type { PathVersion } from '../../../src/domain/learning-path.ts';
import type { App, AppServices } from '../../../src/http/app.ts';
import { buildTestApp } from '../../support/build-test-app.ts';
import type { ErrorBody } from '../../support/error-body.ts';
import { type Spec, exampleBody } from '../../support/openapi-example.ts';
import {
  type ReplanBody,
  createPersonaProfile,
  getPathVersion,
  postReplan,
  postStepDone,
} from '../../support/path-api.ts';
import {
  AI,
  AI_ENGINEERING,
  EXAMPLE_1_GOAL,
  EXAMPLE_3_GOAL,
  LANGCHAIN,
  OPENAI_API,
  PYTHON,
  REDIS,
} from '../../support/persona-skill-graph.ts';

const UNKNOWN_SKILL_ID = 999_999;
const UNUSED_PROFILE_ID = 4_242;
const UNUSED_VERSION = 7;
const REPLAN_PATH = '/skill-profiles/{id}/path-versions';

describe('path version routes', () => {
  const apps: App[] = [];

  const build = async (replaceServices?: (services: AppServices) => AppServices): Promise<App> => {
    const app = await buildTestApp({}, replaceServices);
    apps.push(app);
    return app;
  };

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
  });

  describe('POST /skill-profiles/:id/path-versions', () => {
    it('stores version 1 of example 1 and answers 201, every step open and no diff', async () => {
      // Arrange
      const app = await build();
      const id = await createPersonaProfile(app);

      // Act
      const response = await postReplan(app, id, EXAMPLE_1_GOAL);

      // Assert
      expect(response.statusCode).toBe(201);
      const { path, diff } = response.json<ReplanBody>();
      expect(diff).toBeNull();
      expect(path.version).toBe(1);
      expect(path.steps).toHaveLength(10);
      expect(path.steps.every(({ state }) => state === 'open')).toBe(true);
      expect(path.totalHours).toBe(302);
      expect(path.remainingHours).toBe(302);
      expect(path.nextStep).toBe(AI);
    });

    it('answers example 3 from the real skill data: 246 hours, Python next', async () => {
      const app = await build();
      const id = await createPersonaProfile(app);

      const { path } = (await postReplan(app, id, EXAMPLE_3_GOAL)).json<ReplanBody>();

      expect(path.totalHours).toBe(246);
      expect(path.nextStep).toBe(PYTHON);
    });

    it('stores nothing and answers 200 with an empty diff when the same goal is posted again', async () => {
      const app = await build();
      const id = await createPersonaProfile(app);
      await postReplan(app, id, EXAMPLE_1_GOAL);

      const response = await postReplan(app, id, EXAMPLE_1_GOAL);

      expect(response.statusCode).toBe(200);
      const { path, diff } = response.json<ReplanBody>();
      expect(path.version).toBe(1);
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
      expect((await getPathVersion(app, id, 2)).statusCode).toBe(404);
    });

    it('keeps progress by skill id and answers the diff of example 2', async () => {
      // Arrange: version 1, then AI and OpenAI API marked done.
      const app = await build();
      const id = await createPersonaProfile(app);
      await postReplan(app, id, EXAMPLE_1_GOAL);
      await postStepDone(app, id, AI);
      await postStepDone(app, id, OPENAI_API);

      // Act
      const response = await postReplan(app, id, EXAMPLE_1_GOAL);

      // Assert
      expect(response.statusCode).toBe(201);
      const { path, diff } = response.json<ReplanBody>();
      expect(path.version).toBe(2);
      expect(path.steps).toHaveLength(8);
      expect(path.totalHours).toBe(266);
      expect(diff?.completed.map(({ skillId }) => skillId)).toEqual([AI, OPENAI_API]);
      expect(diff?.added).toEqual([]);
      expect(diff?.removed).toEqual([]);
      expect(diff?.changed).toEqual([
        {
          skillId: AI_ENGINEERING,
          before: { fromLevel: 0, toLevel: 2, hours: 24 },
          after: { fromLevel: 0, toLevel: 2, hours: 20 },
        },
      ]);
      expect(diff?.moved).toEqual([
        { skillId: AI_ENGINEERING, fromPosition: 8, toPosition: 5 },
        { skillId: LANGCHAIN, fromPosition: 7, toPosition: 6 },
      ]);
      expect(diff).toMatchObject({
        remainingHoursBefore: 270,
        remainingHoursAfter: 266,
        nextStepBefore: PYTHON,
        nextStepAfter: PYTHON,
      });
    });

    it('answers the diff of example 3 when the goal is edited after example 1', async () => {
      const app = await build();
      const id = await createPersonaProfile(app);
      await postReplan(app, id, EXAMPLE_1_GOAL);

      const response = await postReplan(app, id, EXAMPLE_3_GOAL);

      expect(response.statusCode).toBe(201);
      const { path, diff } = response.json<ReplanBody>();
      expect(path.version).toBe(2);
      expect(diff?.added.map(({ skillId }) => skillId)).toEqual([REDIS]);
      expect(diff?.removed.map(({ reason }) => reason)).toEqual(['excluded', 'excluded']);
      expect(diff).toMatchObject({
        remainingHoursBefore: 302,
        remainingHoursAfter: 246,
        nextStepBefore: AI,
        nextStepAfter: PYTHON,
      });
    });

    // A second server process reads the latest version before this one stores its own, so both
    // plan the same number. Here every read of the latest version is that stale read; the real
    // insert and primary key decide which request wins.
    it('answers 409 path-version-conflict when another request stored the number first', async () => {
      const app = await build((services) => ({
        ...services,
        pathVersions: { ...services.pathVersions, findLatest: () => undefined },
      }));
      const id = await createPersonaProfile(app);
      expect((await postReplan(app, id, EXAMPLE_1_GOAL)).statusCode).toBe(201);

      const response = await postReplan(app, id, EXAMPLE_3_GOAL);

      expect(response.statusCode).toBe(409);
      expect(response.json<ErrorBody>()).toEqual({
        code: 'path-version-conflict',
        message: `Path version 1 of skill profile ${String(id)} is already stored`,
      });
      expect((await getPathVersion(app, id, 1)).json<PathVersion>().totalHours).toBe(302);
    });

    it('answers 404 for a profile that was never stored', async () => {
      const app = await build();

      const response = await postReplan(app, UNUSED_PROFILE_ID, EXAMPLE_1_GOAL);

      expect(response.statusCode).toBe(404);
      expect(response.json<ErrorBody>().code).toBe('skill-profile-not-found');
    });

    it.each(['abc', '0', '007'])('answers 400 for the profile id %s', async (id) => {
      const app = await build();

      const response = await postReplan(app, id, EXAMPLE_1_GOAL);

      expect(response.statusCode).toBe(400);
      expect(response.json<ErrorBody>().issues?.[0]).toMatch(/^params\/id/);
    });

    it('answers 400 unknown-skill for a target that is not in the graph, and stores nothing', async () => {
      const app = await build();
      const id = await createPersonaProfile(app);
      const goal = { targets: [{ skillId: UNKNOWN_SKILL_ID, level: 2 }], excludedSkillIds: [] };

      const response = await postReplan(app, id, goal);

      expect(response.statusCode).toBe(400);
      expect(response.json<ErrorBody>().code).toBe('unknown-skill');
      expect((await getPathVersion(app, id, 1)).statusCode).toBe(404);
    });

    it('answers 400 invalid-goal for a target listed twice', async () => {
      const app = await build();
      const id = await createPersonaProfile(app);
      const targets = [
        { skillId: REDIS, level: 1 },
        { skillId: REDIS, level: 2 },
      ];

      const response = await postReplan(app, id, { targets, excludedSkillIds: [] });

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
      const id = await createPersonaProfile(app);

      const response = await postReplan(app, id, { ...EXAMPLE_3_GOAL, ...overrides });

      expect(response.statusCode).toBe(400);
      const body = response.json<ErrorBody>();
      expect(body.code).toBe('invalid-request');
      expect(body.issues?.[0]).toMatch(new RegExp(`^body/${path}`));
    });
  });

  describe('GET /skill-profiles/:id/path-versions/:version', () => {
    it('answers a stored version as it was stored, steps without a state', async () => {
      const app = await build();
      const id = await createPersonaProfile(app);
      await postReplan(app, id, EXAMPLE_1_GOAL);

      const response = await getPathVersion(app, id, 1);

      expect(response.statusCode).toBe(200);
      const version = response.json<PathVersion>();
      expect(version).toMatchObject({ version: 1, totalHours: 302 });
      expect(version.steps).toHaveLength(10);
      expect(version.steps[0]).not.toHaveProperty('state');
    });

    it('keeps version 1 as it was after version 2 is stored: the history stays', async () => {
      const app = await build();
      const id = await createPersonaProfile(app);
      await postReplan(app, id, EXAMPLE_1_GOAL);
      const before = (await getPathVersion(app, id, 1)).json<PathVersion>();
      await postStepDone(app, id, AI);

      await postReplan(app, id, EXAMPLE_3_GOAL);

      expect((await getPathVersion(app, id, 1)).json<PathVersion>()).toEqual(before);
      const second = (await getPathVersion(app, id, 2)).json<PathVersion>();
      expect(second.steps.map(({ skillId }) => skillId)).not.toContain(AI);
    });

    it('answers 404 path-version-not-found for a number the profile never stored', async () => {
      const app = await build();
      const id = await createPersonaProfile(app);
      await postReplan(app, id, EXAMPLE_1_GOAL);

      const response = await getPathVersion(app, id, UNUSED_VERSION);

      expect(response.statusCode).toBe(404);
      expect(response.json<ErrorBody>()).toEqual({
        code: 'path-version-not-found',
        message: `Path version ${String(UNUSED_VERSION)} of skill profile ${String(id)} not found`,
      });
    });

    it('answers 404 skill-profile-not-found for a profile that was never stored', async () => {
      const app = await build();

      const response = await getPathVersion(app, UNUSED_PROFILE_ID, 1);

      expect(response.statusCode).toBe(404);
      expect(response.json<ErrorBody>().code).toBe('skill-profile-not-found');
    });

    it.each(['abc', '0', '007'])('answers 400 for the version %s', async (version) => {
      const app = await build();
      const id = await createPersonaProfile(app);

      const response = await getPathVersion(app, id, version);

      expect(response.statusCode).toBe(400);
      expect(response.json<ErrorBody>().issues?.[0]).toMatch(/^params\/version/);
    });
  });

  describe('the OpenAPI document', () => {
    it('shows an example body that stores version 1 of example 3 in /docs with Try it out', async () => {
      // Arrange
      const app = await build();
      const spec = (await app.inject({ method: 'GET', url: '/docs/json' })).json<Spec>();
      const id = await createPersonaProfile(app, exampleBody(spec, '/skill-profiles'));

      // Act
      const response = await postReplan(app, id, exampleBody(spec, REPLAN_PATH));

      // Assert
      expect(response.statusCode).toBe(201);
      expect(response.json<ReplanBody>().path.totalHours).toBe(246);
    });
  });
});

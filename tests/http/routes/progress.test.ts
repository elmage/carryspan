import { afterEach, describe, expect, it } from 'vitest';

import type { PathVersion } from '../../../src/domain/learning-path.ts';
import type { PathProgress } from '../../../src/domain/path-progress.ts';
import type { App } from '../../../src/http/app.ts';
import { buildTestApp } from '../../support/build-test-app.ts';
import type { ErrorBody } from '../../support/error-body.ts';
import {
  createPersonaProfile,
  getPathVersion,
  getProgress,
  postReplan,
  postStepDone,
} from '../../support/path-api.ts';
import {
  AI,
  DOCKER,
  EXAMPLE_1_GOAL,
  OPENAI_API,
  PHP,
  PYTHON,
} from '../../support/persona-skill-graph.ts';

const UNUSED_PROFILE_ID = 4_242;

interface StoredSkill {
  readonly skillId: number;
  readonly level: number;
  readonly yearsOfExperience: number;
}

function stateOf(progress: PathProgress, skillId: number): string | undefined {
  return progress.steps.find((step) => step.skillId === skillId)?.state;
}

describe('progress routes', () => {
  const apps: App[] = [];

  const build = async (): Promise<App> => {
    const app = await buildTestApp();
    apps.push(app);
    return app;
  };

  // A profile with example 1 stored as version 1: the state every progress test starts from.
  const buildWithPath = async (): Promise<{ app: App; id: number }> => {
    const app = await build();
    const id = await createPersonaProfile(app);
    await postReplan(app, id, EXAMPLE_1_GOAL);
    return { app, id };
  };

  const storedSkills = async (app: App, id: number): Promise<readonly StoredSkill[]> =>
    (await app.inject({ method: 'GET', url: `/skill-profiles/${String(id)}` })).json<{
      skills: StoredSkill[];
    }>().skills;

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
  });

  describe('GET /skill-profiles/:id/progress', () => {
    it('reads a fresh version as all open: AI is next and 302 hours remain', async () => {
      // Arrange
      const { app, id } = await buildWithPath();

      // Act
      const response = await getProgress(app, id);

      // Assert
      expect(response.statusCode).toBe(200);
      const progress = response.json<PathProgress>();
      expect(progress.version).toBe(1);
      expect(progress.steps.every(({ state }) => state === 'open')).toBe(true);
      expect(progress.nextStep).toBe(AI);
      expect(progress.remainingHours).toBe(302);
    });

    it('answers 404 path-version-not-found before the first plan is stored', async () => {
      const app = await build();
      const id = await createPersonaProfile(app);

      const response = await getProgress(app, id);

      expect(response.statusCode).toBe(404);
      expect(response.json<ErrorBody>()).toEqual({
        code: 'path-version-not-found',
        message: `Skill profile ${String(id)} has no path version yet`,
      });
    });

    it('answers 404 skill-profile-not-found for a profile that was never stored', async () => {
      const app = await build();

      const response = await getProgress(app, UNUSED_PROFILE_ID);

      expect(response.statusCode).toBe(404);
      expect(response.json<ErrorBody>().code).toBe('skill-profile-not-found');
    });

    it.each(['abc', '0', '007'])('answers 400 for the profile id %s', async (id) => {
      const app = await build();

      const response = await getProgress(app, id);

      expect(response.statusCode).toBe(400);
      expect(response.json<ErrorBody>().issues?.[0]).toMatch(/^params\/id/);
    });
  });

  describe('POST /skill-profiles/:id/progress/steps/:skillId/done', () => {
    it('marks AI done: OpenAI API is next and 294 hours remain', async () => {
      const { app, id } = await buildWithPath();

      const response = await postStepDone(app, id, AI);

      expect(response.statusCode).toBe(200);
      const progress = response.json<PathProgress>();
      expect(stateOf(progress, AI)).toBe('done');
      expect(progress.nextStep).toBe(OPENAI_API);
      expect(progress.remainingHours).toBe(294);
    });

    it('marks AI and OpenAI API done (example 2): Python is next, 270 hours remain', async () => {
      const { app, id } = await buildWithPath();
      await postStepDone(app, id, AI);

      const progress = (await postStepDone(app, id, OPENAI_API)).json<PathProgress>();

      expect(progress.nextStep).toBe(PYTHON);
      expect(progress.remainingHours).toBe(270);
      expect((await getProgress(app, id)).json<PathProgress>()).toEqual(progress);
    });

    it('makes the skill known at its target level, at 0 years when the profile did not have it', async () => {
      const { app, id } = await buildWithPath();

      await postStepDone(app, id, AI);

      expect(await storedSkills(app, id)).toContainEqual({
        skillId: AI,
        level: 1,
        yearsOfExperience: 0,
      });
    });

    it('raises a skill the profile knew and keeps its years', async () => {
      const { app, id } = await buildWithPath();

      await postStepDone(app, id, DOCKER);

      expect(await storedSkills(app, id)).toContainEqual({
        skillId: DOCKER,
        level: 2,
        yearsOfExperience: 0.5,
      });
    });

    it('changes nothing when the same step is marked done twice', async () => {
      const { app, id } = await buildWithPath();
      const first = (await postStepDone(app, id, AI)).json<PathProgress>();
      const skillsAfterFirst = await storedSkills(app, id);

      const second = await postStepDone(app, id, AI);

      expect(second.statusCode).toBe(200);
      expect(second.json<PathProgress>()).toEqual(first);
      expect(await storedSkills(app, id)).toEqual(skillsAfterFirst);
    });

    it('does not touch the stored version: it keeps the hours it was planned with', async () => {
      const { app, id } = await buildWithPath();
      const before = (await getPathVersion(app, id, 1)).json<PathVersion>();

      await postStepDone(app, id, AI);
      await postStepDone(app, id, OPENAI_API);

      expect((await getPathVersion(app, id, 1)).json<PathVersion>()).toEqual(before);
    });

    it('answers 404 path-step-not-found for a skill that is not a step of the version', async () => {
      const { app, id } = await buildWithPath();
      const skillsBefore = await storedSkills(app, id);

      const response = await postStepDone(app, id, PHP);

      expect(response.statusCode).toBe(404);
      expect(response.json<ErrorBody>()).toEqual({
        code: 'path-step-not-found',
        message: `Skill ${String(PHP)} is not a step of path version 1`,
      });
      expect(await storedSkills(app, id)).toEqual(skillsBefore);
    });

    it('answers 404 path-version-not-found before the first plan is stored', async () => {
      const app = await build();
      const id = await createPersonaProfile(app);

      const response = await postStepDone(app, id, AI);

      expect(response.statusCode).toBe(404);
      expect(response.json<ErrorBody>().code).toBe('path-version-not-found');
    });

    it('answers 404 skill-profile-not-found for a profile that was never stored', async () => {
      const app = await build();

      const response = await postStepDone(app, UNUSED_PROFILE_ID, AI);

      expect(response.statusCode).toBe(404);
      expect(response.json<ErrorBody>().code).toBe('skill-profile-not-found');
    });

    it.each(['abc', '0', '007'])('answers 400 for the skill id %s', async (skillId) => {
      const { app, id } = await buildWithPath();

      const response = await postStepDone(app, id, skillId);

      expect(response.statusCode).toBe(400);
      expect(response.json<ErrorBody>().issues?.[0]).toMatch(/^params\/skillId/);
    });
  });
});

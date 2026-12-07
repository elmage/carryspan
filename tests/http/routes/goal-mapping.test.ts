import { afterEach, describe, expect, it } from 'vitest';

import type { SkillProfile } from '../../../src/domain/skill-profile.ts';
import type { GoalMapping } from '../../../src/domain/template-goal-mapping.ts';
import type { App } from '../../../src/http/app.ts';
import { buildTestApp } from '../../support/build-test-app.ts';
import type { ErrorBody } from '../../support/error-body.ts';
import { AI_ENGINEER_RAG_TARGETS, PERSONA_SKILLS } from '../../support/persona-skill-graph.ts';

const UNUSED_PROFILE_ID = 4_242;

function profileWithGoal(type: SkillProfile['goal']['type'], text: string): object {
  return { skills: PERSONA_SKILLS, goal: { type, text }, dailyMinutes: 60 };
}

describe('goal mapping routes', () => {
  const apps: App[] = [];

  const build = async (): Promise<App> => {
    const app = await buildTestApp();
    apps.push(app);
    return app;
  };

  const createProfile = async (app: App, payload: object): Promise<number> => {
    const response = await app.inject({ method: 'POST', url: '/skill-profiles', payload });
    expect(response.statusCode).toBe(201);
    return response.json<{ id: number }>().id;
  };

  const mapGoal = (app: App, id: number | string) =>
    app.inject({ method: 'GET', url: `/skill-profiles/${String(id)}/goal-mapping` });

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
  });

  describe('GET /skill-profiles/:id/goal-mapping', () => {
    it('maps the goal of the persona to the 11 ai-engineer-rag targets', async () => {
      // Arrange
      const app = await build();
      const id = await createProfile(app, profileWithGoal('role', 'AI engineer building RAG apps'));

      // Act
      const response = await mapGoal(app, id);

      // Assert
      expect(response.statusCode).toBe(200);
      expect(response.json<GoalMapping>()).toEqual({
        templateId: 'ai-engineer-rag',
        targets: AI_ENGINEER_RAG_TARGETS,
      });
    });

    it.each([
      ['stack', 'TypeScript full stack developer', 'fullstack-typescript'],
      ['role', 'DevOps engineer with Kubernetes and Terraform', 'devops-cloud'],
      ['role', 'Data analyst with SQL and Tableau', 'data-analyst'],
      ['role', 'Backend Python developer', 'backend-python'],
    ] as const)('maps the %s goal "%s" to %s', async (type, text, templateId) => {
      const app = await build();
      const id = await createProfile(app, profileWithGoal(type, text));

      const mapping = (await mapGoal(app, id)).json<GoalMapping>();

      expect(mapping.templateId).toBe(templateId);
    });

    it('answers no template and no targets for a goal no keyword matches', async () => {
      const app = await build();
      const id = await createProfile(app, profileWithGoal('role', 'Pastry chef'));

      const response = await mapGoal(app, id);

      expect(response.statusCode).toBe(200);
      expect(response.json<GoalMapping>()).toEqual({ templateId: null, targets: [] });
    });

    it('answers 404 for a profile that was never stored', async () => {
      const app = await build();

      const response = await mapGoal(app, UNUSED_PROFILE_ID);

      expect(response.statusCode).toBe(404);
      expect(response.json<ErrorBody>()).toEqual({
        code: 'skill-profile-not-found',
        message: `Skill profile ${String(UNUSED_PROFILE_ID)} not found`,
      });
    });

    it.each(['abc', '0', '007'])('answers 400 for the profile id %s', async (id) => {
      const app = await build();

      const response = await mapGoal(app, id);

      expect(response.statusCode).toBe(400);
      expect(response.json<ErrorBody>().issues?.[0]).toMatch(/^params\/id/);
    });
  });
});

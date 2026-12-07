import { afterEach, describe, expect, it } from 'vitest';

import type { App } from '../../../src/http/app.ts';
import { buildTestApp } from '../../support/build-test-app.ts';

const PYTHON = 75;
const JAVASCRIPT = 7;
const UNKNOWN_SKILL_ID = 999_999;
const UNUSED_PROFILE_ID = 4_242;

interface ErrorBody {
  readonly code: string;
  readonly message: string;
  readonly issues?: readonly string[];
}

interface SpecOperation {
  readonly requestBody?: {
    readonly content?: Record<string, { readonly example?: unknown }>;
  };
}

interface Spec {
  readonly paths?: Record<string, Record<string, SpecOperation> | undefined>;
}

// Python is listed first on purpose: the API hands skills back ascending by skill id.
function exampleProfile(overrides: Record<string, unknown> = {}) {
  return {
    skills: [
      { skillId: PYTHON, level: 4, yearsOfExperience: 6.5 },
      { skillId: JAVASCRIPT, level: 2, yearsOfExperience: 0 },
    ],
    goal: { type: 'role', text: 'AI engineer building RAG apps' },
    dailyMinutes: 60,
    ...overrides,
  };
}

function skillWith(overrides: Record<string, unknown>) {
  return { skillId: PYTHON, level: 2, yearsOfExperience: 1, ...overrides };
}

// Fails with a clear message when the spec has no example, instead of casting an unknown value.
function asRequestBody(example: unknown): object {
  if (typeof example !== 'object' || example === null) {
    throw new Error('the OpenAPI document has no example request body for POST /skill-profiles');
  }
  return example;
}

describe('skill profile routes', () => {
  const apps: App[] = [];

  const build = async (): Promise<App> => {
    const app = await buildTestApp();
    apps.push(app);
    return app;
  };

  const createProfile = (app: App, payload: object) =>
    app.inject({ method: 'POST', url: '/skill-profiles', payload });

  const fetchProfile = (app: App, id: number | string) =>
    app.inject({ method: 'GET', url: `/skill-profiles/${String(id)}` });

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
  });

  describe('POST /skill-profiles', () => {
    it('stores the profile and answers 201 with its id, skills ascending by skill id', async () => {
      // Arrange
      const app = await build();

      // Act
      const response = await createProfile(app, exampleProfile());

      // Assert
      expect(response.statusCode).toBe(201);
      expect(response.json<unknown>()).toEqual({
        id: 1,
        skills: [
          { skillId: JAVASCRIPT, level: 2, yearsOfExperience: 0 },
          { skillId: PYTHON, level: 4, yearsOfExperience: 6.5 },
        ],
        goal: { type: 'role', text: 'AI engineer building RAG apps' },
        dailyMinutes: 60,
      });
    });

    it('gives every profile its own id', async () => {
      const app = await build();

      const first = await createProfile(app, exampleProfile());
      const second = await createProfile(app, exampleProfile());

      expect(first.json<{ id: number }>().id).not.toBe(second.json<{ id: number }>().id);
    });

    it('accepts a profile with no skills', async () => {
      const app = await build();

      const response = await createProfile(app, exampleProfile({ skills: [] }));

      expect(response.statusCode).toBe(201);
      expect(response.json<{ skills: unknown[] }>().skills).toEqual([]);
    });

    it('rejects a skill that is not in the graph with 400, names it, and stores nothing', async () => {
      const app = await build();
      const skills = [skillWith({}), skillWith({ skillId: UNKNOWN_SKILL_ID })];

      const response = await createProfile(app, exampleProfile({ skills }));

      expect(response.statusCode).toBe(400);
      expect(response.json<ErrorBody>()).toEqual({
        code: 'unknown-skill',
        message: `Unknown skill id: ${String(UNKNOWN_SKILL_ID)}`,
      });
      expect((await fetchProfile(app, 1)).statusCode).toBe(404);
    });

    it('rejects a skill listed twice with 400 and stores nothing', async () => {
      const app = await build();
      const skills = [skillWith({}), skillWith({ level: 3 })];

      const response = await createProfile(app, exampleProfile({ skills }));

      expect(response.statusCode).toBe(400);
      expect(response.json<ErrorBody>()).toMatchObject({
        code: 'invalid-profile',
        issues: [`skill ${String(PYTHON)} is listed more than once`],
      });
      expect((await fetchProfile(app, 1)).statusCode).toBe(404);
    });

    it.each([
      ['level 0, which is never stored', { skills: [skillWith({ level: 0 })] }, 'skills/0/level'],
      ['level 5', { skills: [skillWith({ level: 5 })] }, 'skills/0/level'],
      [
        'negative years',
        { skills: [skillWith({ yearsOfExperience: -1 })] },
        'skills/0/yearsOfExperience',
      ],
      ['too few daily minutes', { dailyMinutes: 14 }, 'dailyMinutes'],
      ['too many daily minutes', { dailyMinutes: 481 }, 'dailyMinutes'],
      ['a blank goal text', { goal: { type: 'role', text: '   ' } }, 'goal/text'],
      ['a goal type that does not exist', { goal: { type: 'hobby', text: 'Rust' } }, 'goal/type'],
      ['a missing goal', { goal: undefined }, 'goal'],
    ])('rejects %s with 400 and says where', async (_name, overrides, path) => {
      const app = await build();

      const response = await createProfile(app, exampleProfile(overrides));

      expect(response.statusCode).toBe(400);
      const body = response.json<ErrorBody>();
      expect(body.code).toBe('invalid-request');
      expect(body.issues?.[0]).toMatch(new RegExp(`^body/${path}`));
    });
  });

  describe('GET /skill-profiles/:id', () => {
    it('returns the profile that was created, exactly as the create answered', async () => {
      // Arrange
      const app = await build();
      const created = (await createProfile(app, exampleProfile())).json<{ id: number }>();

      // Act
      const response = await fetchProfile(app, created.id);

      // Assert
      expect(response.statusCode).toBe(200);
      expect(response.json<unknown>()).toEqual(created);
    });

    it('answers 404 for an id that was never stored', async () => {
      const app = await build();
      await createProfile(app, exampleProfile());

      const response = await fetchProfile(app, UNUSED_PROFILE_ID);

      expect(response.statusCode).toBe(404);
      expect(response.json<ErrorBody>()).toEqual({
        code: 'skill-profile-not-found',
        message: `Skill profile ${String(UNUSED_PROFILE_ID)} not found`,
      });
    });

    // Number() would turn several of these into a real id, giving one profile many URLs.
    it.each(['abc', '0', '-1', '1.5', '1e3', '0x10', '007', '%205', '99999999999999999999'])(
      'answers 400 for the id %s',
      async (id) => {
        const app = await build();

        const response = await fetchProfile(app, id);

        expect(response.statusCode).toBe(400);
        expect(response.json<ErrorBody>().issues?.[0]).toMatch(/^params\/id/);
      },
    );
  });

  describe('the OpenAPI document', () => {
    it('shows an example body that the API accepts, so Try it out works in /docs', async () => {
      // Arrange
      const app = await build();
      const spec = (await app.inject({ method: 'GET', url: '/docs/json' })).json<Spec>();
      const example = asRequestBody(
        spec.paths?.['/skill-profiles']?.post?.requestBody?.content?.['application/json']?.example,
      );

      // Act
      const response = await createProfile(app, example);

      // Assert
      expect(response.statusCode).toBe(201);
    });
  });
});

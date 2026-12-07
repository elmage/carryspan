import { afterEach, describe, expect, it } from 'vitest';

import type { GapAnalysis } from '../../../src/domain/gap-analysis.ts';
import type { App } from '../../../src/http/app.ts';
import { buildTestApp } from '../../support/build-test-app.ts';
import {
  AI_ENGINEER_RAG_TARGETS,
  DOCKER,
  POSTGRESQL,
  PERSONA_SKILLS,
  PROMPT_ENGINEERING,
  RAG,
  REDIS,
  REST_API,
} from '../../support/persona-skill-graph.ts';

const UNKNOWN_SKILL_ID = 999_999;
const UNUSED_PROFILE_ID = 4_242;
const GAP_ANALYSIS_PATH = '/skill-profiles/{id}/gap-analysis';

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

const PERSONA_PROFILE = {
  skills: PERSONA_SKILLS,
  goal: { type: 'role', text: 'AI engineer building RAG apps' },
  dailyMinutes: 60,
};

// "Remove Docker, add Redis" on top of the ai-engineer-rag template.
const WITHOUT_DOCKER_WITH_REDIS = {
  targets: [...AI_ENGINEER_RAG_TARGETS, { skillId: REDIS, level: 2 }],
  excludedSkillIds: [DOCKER],
};

// Example 3 of docs/domain.md section 10: the same, with Prompt Engineering removed as well.
const EXAMPLE_3_GOAL = {
  ...WITHOUT_DOCKER_WITH_REDIS,
  excludedSkillIds: [DOCKER, PROMPT_ENGINEERING],
};

function totalHours({ steps }: GapAnalysis): number {
  return steps.reduce((sum, { hours }) => sum + hours, 0);
}

// Fails with a clear message when the spec has no example, instead of casting an unknown value.
function exampleBody(spec: Spec, path: string): object {
  const example = spec.paths?.[path]?.post?.requestBody?.content?.['application/json']?.example;
  if (typeof example !== 'object' || example === null) {
    throw new Error(`the OpenAPI document has no example request body for POST ${path}`);
  }
  return example;
}

describe('gap analysis routes', () => {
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

  const analyzeGap = (app: App, id: number | string, payload: object) =>
    app.inject({ method: 'POST', url: `/skill-profiles/${String(id)}/gap-analysis`, payload });

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
  });

  describe('POST /skill-profiles/:id/gap-analysis', () => {
    it('answers example 3 of docs/domain.md from the real skill data: 246 hours', async () => {
      // Arrange
      const app = await build();
      const id = await createProfile(app);

      // Act
      const response = await analyzeGap(app, id, EXAMPLE_3_GOAL);

      // Assert
      expect(response.statusCode).toBe(200);
      const analysis = response.json<GapAnalysis>();
      expect(analysis.steps.map(({ skillId, hours }) => [skillId, hours])).toEqual([
        [POSTGRESQL, 14],
        [REDIS, 16],
        [75, 56], // Python
        [558, 24], // OpenAI API
        [612, 24], // LangChain
        [RAG, 56],
        [1336, 8], // AI
        [1574, 24], // AI Engineering
        [1628, 24], // Claude Code
      ]);
      expect(totalHours(analysis)).toBe(246);
      expect(analysis.alreadyMet).toEqual([REST_API]);
      expect(analysis.warnings).toEqual([
        {
          code: 'excluded-prerequisite',
          severity: 'warning',
          skillIds: [RAG, PROMPT_ENGINEERING],
        },
        { code: 'family-not-known', severity: 'info', skillIds: [POSTGRESQL] },
      ]);
    });

    it('remove Docker, add Redis: Docker leaves without a warning and Redis joins', async () => {
      const app = await build();
      const id = await createProfile(app);

      const analysis = (await analyzeGap(app, id, WITHOUT_DOCKER_WITH_REDIS)).json<GapAnalysis>();

      const skillIds = analysis.steps.map(({ skillId }) => skillId);
      expect(skillIds).not.toContain(DOCKER);
      expect(analysis.steps).toContainEqual({
        skillId: REDIS,
        fromLevel: 1,
        toLevel: 2,
        hours: 16,
        origin: 'goal',
        requiredBy: [],
      });
      expect(analysis.warnings.map(({ code }) => code)).toEqual(['family-not-known', 'large-plan']);
    });

    it('stores nothing: the profile reads the same before and after', async () => {
      const app = await build();
      const id = await createProfile(app);
      const before = await app.inject({ method: 'GET', url: `/skill-profiles/${String(id)}` });

      await analyzeGap(app, id, EXAMPLE_3_GOAL);

      const after = await app.inject({ method: 'GET', url: `/skill-profiles/${String(id)}` });
      expect(after.json<unknown>()).toEqual(before.json<unknown>());
    });

    it('answers 404 for a profile that was never stored', async () => {
      const app = await build();

      const response = await analyzeGap(app, UNUSED_PROFILE_ID, EXAMPLE_3_GOAL);

      expect(response.statusCode).toBe(404);
      expect(response.json<ErrorBody>()).toEqual({
        code: 'skill-profile-not-found',
        message: `Skill profile ${String(UNUSED_PROFILE_ID)} not found`,
      });
    });

    it.each(['abc', '0', '007'])('answers 400 for the profile id %s', async (id) => {
      const app = await build();

      const response = await analyzeGap(app, id, EXAMPLE_3_GOAL);

      expect(response.statusCode).toBe(400);
      expect(response.json<ErrorBody>().issues?.[0]).toMatch(/^params\/id/);
    });

    it.each([
      ['target', { targets: [{ skillId: UNKNOWN_SKILL_ID, level: 2 }], excludedSkillIds: [] }],
      [
        'excluded skill',
        { targets: [{ skillId: REDIS, level: 2 }], excludedSkillIds: [UNKNOWN_SKILL_ID] },
      ],
    ])('answers 400 unknown-skill for a %s not in the graph', async (_name, payload) => {
      const app = await build();
      const id = await createProfile(app);

      const response = await analyzeGap(app, id, payload);

      expect(response.statusCode).toBe(400);
      expect(response.json<ErrorBody>()).toEqual({
        code: 'unknown-skill',
        message: `Unknown skill id: ${String(UNKNOWN_SKILL_ID)}`,
      });
    });

    it('answers 400 invalid-profile for a target listed twice', async () => {
      const app = await build();
      const id = await createProfile(app);
      const targets = [
        { skillId: REDIS, level: 1 },
        { skillId: REDIS, level: 2 },
      ];

      const response = await analyzeGap(app, id, { targets, excludedSkillIds: [] });

      expect(response.statusCode).toBe(400);
      expect(response.json<ErrorBody>()).toMatchObject({
        code: 'invalid-profile',
        issues: [`target skill ${String(REDIS)} is listed more than once`],
      });
    });

    it.each([
      ['a target at level 0', { targets: [{ skillId: REDIS, level: 0 }] }, 'targets/0/level'],
      ['a target at level 5', { targets: [{ skillId: REDIS, level: 5 }] }, 'targets/0/level'],
      ['no targets list', { targets: undefined }, 'targets'],
      ['no exclusions list', { excludedSkillIds: undefined }, 'excludedSkillIds'],
    ])('answers 400 for %s and says where', async (_name, overrides, path) => {
      const app = await build();
      const id = await createProfile(app);

      const response = await analyzeGap(app, id, { ...EXAMPLE_3_GOAL, ...overrides });

      expect(response.statusCode).toBe(400);
      const body = response.json<ErrorBody>();
      expect(body.code).toBe('invalid-request');
      expect(body.issues?.[0]).toMatch(new RegExp(`^body/${path}`));
    });
  });

  describe('the OpenAPI document', () => {
    it('shows example bodies that reproduce example 3 in /docs with Try it out', async () => {
      // Arrange
      const app = await build();
      const spec = (await app.inject({ method: 'GET', url: '/docs/json' })).json<Spec>();
      const id = await createProfile(app, exampleBody(spec, '/skill-profiles'));

      // Act
      const response = await analyzeGap(app, id, exampleBody(spec, GAP_ANALYSIS_PATH));

      // Assert
      expect(response.statusCode).toBe(200);
      expect(totalHours(response.json<GapAnalysis>())).toBe(246);
    });
  });
});
